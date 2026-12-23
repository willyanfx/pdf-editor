import { useEditorStore } from "../store/useEditorStore";
import { useBookmarksUiStore } from "../store/useBookmarksUiStore";
import { askChoice } from "../store/useChoiceStore";
import { usePreferencesStore } from "../store/usePreferencesStore";
import { useTabsStore } from "../store/useTabsStore";
import { useToastStore } from "../store/useToastStore";
import { useViewerStore } from "../store/useViewerStore";
import { conversionErrorMessage } from "./conversionError";
import { CONVERTIBLE_ACCEPT, isConvertible } from "./fileTypes";
import { extOf, imageFileToDataUrl, imageSize, isImageFile } from "./imageFile";
import { placeAtPoint, placedSize, type PagePoint } from "./imagePlacement";
import type { InsertProgress, InsertSource } from "./pageInsert";
import { VIEWER_WIDTH } from "./pdfGeometry";
import { openTab } from "./tabs";
import { resolveImagePlacement, type ImagePlacement } from "./signatureZones";

/** File picker filter for everything the app can open. */
export const OPENABLE_ACCEPT = "application/pdf,.pdf," + CONVERTIBLE_ACCEPT;

export function isPdfFile(file: File): boolean {
  return file.type === "application/pdf" || extOf(file.name) === "pdf";
}

/** The files the app can use, in order. Says so about any it can't, rather
 * than leaving the user wondering where they went. */
export function usableFiles(files: Iterable<File>): File[] {
  const usable: File[] = [];
  const skipped: File[] = [];
  for (const f of files) (isPdfFile(f) || isConvertible(f) ? usable : skipped).push(f);
  if (skipped.length) {
    const what = skipped.length === 1 ? `“${skipped[0].name}”` : `${skipped.length} files`;
    useToastStore
      .getState()
      .addToast(`Can’t open ${what}. Use PDF, Word, Excel, HTML or image files.`, "error");
  }
  return usable;
}

const toSource = (file: File): InsertSource => ({
  kind: isPdfFile(file) ? "pdf" : "convert",
  file,
});

/** Run `work` with a progress toast when there are enough files to wait for. */
async function withProgress<T>(
  label: string,
  count: number,
  work: (onProgress?: InsertProgress) => Promise<T>,
): Promise<T> {
  if (count < 2) return work();
  const { addProgressToast, updateToast, dismissToast } = useToastStore.getState();
  const id = addProgressToast(label, "info");
  try {
    return await work((done, total) => updateToast(id, { progress: done / total }));
  } finally {
    dismissToast(id);
  }
}

/** Show the Pages panel, where pages are dragged into order or removed. */
function showPages(): void {
  useBookmarksUiStore.getState().showTab("pages");
}

/** Open one file in a tab of its own, converting it first if it isn't a PDF.
 * Resolves false when it can't be read. */
async function openOne(file: File): Promise<boolean> {
  if (isPdfFile(file)) {
    openTab(file);
    return true;
  }
  const { addToast } = useToastStore.getState();
  try {
    const { convertToPdf } = await import("./convertToPdf");
    const bytes = await convertToPdf(file);
    const name = file.name.replace(/\.[^.]+$/, "") + ".pdf";
    openTab(new File([bytes.slice()], name, { type: "application/pdf" }));
    addToast("Converted to PDF", "success");
    return true;
  } catch (err) {
    addToast(conversionErrorMessage(err), "error");
    return false;
  }
}

/** Combine files, in order, into a new document in a tab of its own. Resolves
 * false when one can't be read. */
export async function combineAsNew(files: File[]): Promise<boolean> {
  const { addToast } = useToastStore.getState();
  try {
    const bytes = await withProgress(
      `Combining ${files.length} files…`,
      files.length,
      async (onProgress) => {
        const { sourcesToDoc } = await import("./pageInsert");
        return (await sourcesToDoc(files.map(toSource), onProgress)).save();
      },
    );
    // It exists nowhere but here until it is downloaded, so it counts as changed:
    // autosaved, and not closed without a warning.
    openTab(new File([bytes.slice()], "Combined.pdf", { type: "application/pdf" }), {
      unsaved: true,
    });
    showPages();
    addToast(`${files.length} files combined. Drag pages to reorder them.`, "success", 5000);
    return true;
  } catch (err) {
    addToast(conversionErrorMessage(err), "error");
    return false;
  }
}

/** Open a new, empty one-page PDF in a tab of its own. Nothing is lost by closing
 * it until something is added, so it doesn't count as unsaved. */
export async function openBlank(): Promise<void> {
  const { sourcesToDoc } = await import("./pageInsert");
  const bytes = await (await sourcesToDoc([{ kind: "blank", size: "letter" }])).save();
  const taken = new Set(useTabsStore.getState().tabs.map((t) => t.name));
  let name = "Untitled.pdf";
  for (let n = 2; taken.has(name); n++) name = `Untitled ${n}.pdf`;
  openTab(new File([bytes.slice()], name, { type: "application/pdf" }));
}

/** Whether several files should become one document or a tab each; null when the
 * user backs out. Images are pages of something, so they are always joined. */
async function howToOpen(files: File[]): Promise<"tabs" | "combine" | null> {
  if (files.every(isImageFile)) return "combine";
  const { openSeveral } = usePreferencesStore.getState();
  if (openSeveral !== "ask") return openSeveral;
  const answer = await askChoice(
    `Open ${files.length} files`,
    "Open each one in its own tab, or join them into one PDF in the order you chose them. Settings can remember your choice.",
    [
      { id: "tabs", label: "Separate tabs" },
      { id: "combine", label: "Combine into one" },
    ],
  );
  return answer as "tabs" | "combine" | null;
}

/** Open files. What is already open stays open in its own tab. */
export async function openFiles(files: Iterable<File> | null | undefined): Promise<void> {
  // Read the list before any await: a FileList empties when its input is reset.
  const list = usableFiles(Array.from(files ?? []));
  if (list.length < 2) {
    if (list[0]) await openOne(list[0]);
    return;
  }
  const how = await howToOpen(list);
  if (how === "combine") await combineAsNew(list);
  // One at a time, so the tabs come out in the order the files were given.
  if (how === "tabs") for (const file of list) await openOne(file);
}

/** Add files as new pages at `position` in the page order (default: the end). */
export async function insertFiles(files: Iterable<File>, position?: number): Promise<void> {
  const list = usableFiles(Array.from(files));
  const store = useEditorStore.getState();
  if (!list.length || !store.file) return;
  const created = await withProgress(`Adding ${list.length} files…`, list.length, (onProgress) =>
    store.insertPages(list.map(toSource), position ?? store.pageOrder.length, onProgress),
  );
  if (created) announceAdded(created);
  // Otherwise the store has already said what went wrong.
}

function announceAdded(created: number[]): void {
  useViewerStore.setState({ revealPage: created[0] ?? null });
  showPages();
  useToastStore
    .getState()
    .addToast(created.length === 1 ? "Page added" : `${created.length} pages added`, "success");
}

/** Combine files around the open document, which keeps its edits and undo
 * history. Resolves true when it worked. */
export async function combineAround(before: File[], after: File[]): Promise<boolean> {
  const count = before.length + after.length;
  const created = await withProgress(`Combining ${count + 1} files…`, count + 1, (onProgress) =>
    useEditorStore.getState().surroundPages(before.map(toSource), after.map(toSource), onProgress),
  );
  if (created) announceAdded(created);
  return created !== null;
}

/** Route files dropped on the window. `point` is where on a page they landed,
 * or null when it wasn't on one. */
export async function dropFiles(files: Iterable<File>, point: PagePoint | null): Promise<void> {
  const list = usableFiles(Array.from(files));
  if (!list.length) return;
  const { file, selectedPageIndex, pageOrder } = useEditorStore.getState();
  if (!file) return openFiles(list);

  if (list.every(isImageFile)) {
    const one = list.length === 1;
    const page = pageOrder.indexOf(point?.pageIndex ?? selectedPageIndex) + 1;
    // New pages follow the page they were dropped on, or go last.
    const after = point ? page : pageOrder.length;
    const where = after < pageOrder.length ? `after page ${after}` : "at the end";
    const answer = await askChoice(
      one ? `Add “${list[0].name}”` : `Add ${list.length} images`,
      one
        ? `Place the image on the page, where you can move and resize it, or add it as a new page ${where}.`
        : `Place the images on the page, where you can move and resize them, or add each one as a new page ${where}.`,
      [
        { id: "place", label: page > 0 ? `Place on page ${page}` : "Place on this page" },
        { id: "pages", label: one ? "Add as a page" : "Add as pages" },
      ],
    );
    if (answer === "pages") return insertFiles(list, after);
    if (answer === "place") return addImages(list, point);
    return;
  }

  const what = list.length === 1 ? `“${list[0].name}”` : `${list.length} files`;
  const answer = await askChoice(
    `Open ${what}`,
    `Open in a new tab, or add the pages to the end of “${file.name}”.`,
    [
      { id: "open", label: list.length === 1 ? "New tab" : "New tabs" },
      { id: "add", label: "Add pages here" },
    ],
  );
  if (answer === "add") return insertFiles(list);
  if (answer === "open") return openFiles(list);
}

/**
 * Fetch a PDF from a URL and open it in a new tab. Throws on network/CORS
 * failure, a non-OK response, or a non-PDF payload so callers can show a toast.
 * The derived filename is the URL's last path segment (fallback "document.pdf").
 */
export async function openPdfFromUrl(url: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    // fetch rejects on network errors and (opaquely) on CORS blocks.
    throw new Error("network-or-cors");
  }
  if (!res.ok) throw new Error(`http-${res.status}`);

  const blob = await res.blob();
  const looksPdf =
    blob.type === "application/pdf" || /\.pdf(\?|#|$)/i.test(url) || blob.type === "";
  if (!looksPdf) throw new Error("not-a-pdf");

  const name = url.split(/[?#]/)[0].split("/").pop() || "document.pdf";
  const fileName = /\.pdf$/i.test(name) ? name : `${name || "document"}.pdf`;
  const bytes = await blob.arrayBuffer();
  const file = new File([bytes], fileName, { type: "application/pdf" });
  openTab(file);
}

type PlacedImage = { dataUrl: string; size: { width: number; height: number } };

/** A page's height in 800px screen space, read off the viewer; US Letter when the
 * page isn't showing. */
function shownPageHeight(pageIndex: number): number {
  const shell =
    typeof document === "undefined"
      ? null
      : document.querySelector<HTMLElement>(`.page-shell[data-page-index="${pageIndex}"]`);
  return shell?.offsetHeight || (VIEWER_WIDTH * 11) / 8.5;
}

/** Where images go without a drop point: the targeted signature zone for the
 * first (fitted to it), otherwise near the page's top left, stepping off any
 * image already in that exact spot. */
function defaultPlacements(images: PlacedImage[]): (ImagePlacement & { pageIndex: number })[] {
  const { edits, selectedPageIndex, signaturePlacement } = useEditorStore.getState();
  const taken = edits
    .filter((e) => e.type === "image" && e.pageIndex === selectedPageIndex)
    .map((e) => ({ x: e.x, y: e.y }));
  const pageHeight = shownPageHeight(selectedPageIndex);
  return images.map(({ size }, i) => {
    if (signaturePlacement && i === 0) {
      const { pageIndex, x, y, width, height } = signaturePlacement;
      const zone = { id: "placement", kind: "signature" as const, x, y, width, height };
      return { ...resolveImagePlacement(zone, size), pageIndex };
    }
    const origin = resolveImagePlacement(null, size);
    const centre = {
      pageIndex: selectedPageIndex,
      x: origin.x + size.width / 2,
      y: origin.y + size.height / 2,
      pageHeight,
    };
    let placed = placeAtPoint(size, centre, 0);
    // Each taken spot rules out at most a few steps; the limit only guards the loop.
    for (let nth = 1; nth < 500; nth++) {
      const { x, y } = placed;
      if (!taken.some((t) => t.x === x && t.y === y)) break;
      placed = placeAtPoint(size, centre, nth);
    }
    taken.push({ x: placed.x, y: placed.y });
    return { ...placed, pageIndex: selectedPageIndex };
  });
}

/** Add images to a page as one undo step, leaving a single one selected. */
function placeImages(images: PlacedImage[], point: PagePoint | null): void {
  if (!images.length) return;
  const { addEdit, addEdits, signaturePlacement, setSignaturePlacement } =
    useEditorStore.getState();
  const placements = point
    ? images.map(({ size }, i) => ({
        ...placeAtPoint(size, point, i),
        pageIndex: point.pageIndex,
      }))
    : defaultPlacements(images);
  const edits = images.map(({ dataUrl }, i) => ({
    id: crypto.randomUUID(),
    type: "image" as const,
    ...placements[i],
    dataUrl,
    origin: "added" as const,
  }));
  if (edits.length === 1) addEdit(edits[0]);
  else addEdits(edits);
  if (!point && signaturePlacement) setSignaturePlacement(null);
}

/** Add one image from a data URL (the signature dialog) to the current page, or
 * to the signature zone that is targeted. */
export function addImageDataUrl(dataUrl: string, size: { width: number; height: number }): void {
  placeImages([{ dataUrl, size }], null);
}

/**
 * Place image files on a page, in their own proportions: around `point` when they
 * were dropped there, else near the top left of the current page. Several step
 * down-right so none hides another.
 */
export async function addImages(files: File[], point: PagePoint | null = null): Promise<void> {
  const { file: target } = useEditorStore.getState();
  const images: PlacedImage[] = [];
  for (const file of files) {
    try {
      const dataUrl = await imageFileToDataUrl(file);
      images.push({ dataUrl, size: placedSize(await imageSize(dataUrl)) });
    } catch {
      // Counted below.
    }
  }
  // Pages may have been added, or another document opened, while these were being
  // read; `point` and the selected page would then be somewhere else.
  if (useEditorStore.getState().file === target) {
    placeImages(images, point);
  } else if (images.length) {
    useToastStore
      .getState()
      .addToast(
        "The document changed while the images were being read, so they weren’t added. Try again.",
        "error",
      );
  }
  const failed = files.length - images.length;
  if (failed) {
    const what = files.length === 1 ? `“${files[0].name}”` : `${failed} of ${files.length} images`;
    useToastStore.getState().addToast(`Couldn’t read ${what}.`, "error");
  }
}

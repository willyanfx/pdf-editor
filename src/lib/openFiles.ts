import { isDocumentDirty, useEditorStore } from "../store/useEditorStore";
import { useBookmarksUiStore } from "../store/useBookmarksUiStore";
import { askChoice } from "../store/useChoiceStore";
import { useToastStore } from "../store/useToastStore";
import { useViewerStore } from "../store/useViewerStore";
import { conversionErrorMessage } from "./conversionError";
import { CONVERTIBLE_ACCEPT, isConvertible } from "./fileTypes";
import { extOf, imageFileToDataUrl, imageSize, isImageFile } from "./imageFile";
import { CASCADE, placeAtPoint, placedSize, type PagePoint } from "./imagePlacement";
import type { InsertProgress, InsertSource } from "./pageInsert";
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

/** Resolves true when the open document may be replaced: nothing is open, it has
 * no changes to lose, or the user says so. */
export async function confirmReplace(): Promise<boolean> {
  const { file } = useEditorStore.getState();
  if (!file || !isDocumentDirty()) return true;
  const answer = await askChoice(
    `Replace “${file.name}”?`,
    "Your changes to it haven’t been downloaded and will be lost.",
    [{ id: "replace", label: "Replace", danger: true }],
  );
  return answer === "replace";
}

/** Make `files` the open document: one file opens as is, several become one
 * document in the order given. Asks nothing; see openFiles. */
async function openAsDocument(files: File[]): Promise<void> {
  const { setFile } = useEditorStore.getState();
  const { addToast } = useToastStore.getState();
  if (files.length === 1 && isPdfFile(files[0])) {
    setFile(files[0]);
    return;
  }
  try {
    if (files.length === 1) {
      const { convertToPdf } = await import("./convertToPdf");
      const bytes = await convertToPdf(files[0]);
      const name = files[0].name.replace(/\.[^.]+$/, "") + ".pdf";
      setFile(new File([bytes.slice()], name, { type: "application/pdf" }));
      addToast("Converted to PDF", "success");
      return;
    }
    const bytes = await withProgress(
      `Combining ${files.length} files…`,
      files.length,
      async (onProgress) => {
        const { sourcesToDoc } = await import("./pageInsert");
        return (await sourcesToDoc(files.map(toSource), onProgress)).save();
      },
    );
    setFile(new File([bytes.slice()], "Combined.pdf", { type: "application/pdf" }));
    showPages();
    addToast(`${files.length} files combined. Drag pages to reorder them.`, "success", 5000);
  } catch (err) {
    addToast(conversionErrorMessage(err), "error");
  }
}

/** Open files the user picked to open: they become the document. */
export async function openFiles(files: Iterable<File> | null | undefined): Promise<void> {
  // Read the list before any await: a FileList empties when its input is reset.
  const list = usableFiles(Array.from(files ?? []));
  if (!list.length || !(await confirmReplace())) return;
  await openAsDocument(list);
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

/** Combine files into a new document, replacing the open one. Resolves false
 * when the user decides to keep it. */
export async function combineAsNew(files: File[]): Promise<boolean> {
  if (!(await confirmReplace())) return false;
  await openAsDocument(files);
  return true;
}

/** Route files dropped on the window. `point` is where on a page they landed,
 * or null when it wasn't on one. */
export async function dropFiles(files: Iterable<File>, point: PagePoint | null): Promise<void> {
  const list = usableFiles(Array.from(files));
  if (!list.length) return;
  const { file, selectedPageIndex, pageOrder } = useEditorStore.getState();
  if (!file) return openAsDocument(list);

  if (list.every(isImageFile)) {
    if (list.length === 1) return addImages(list, point);
    const page = pageOrder.indexOf(point?.pageIndex ?? selectedPageIndex) + 1;
    const answer = await askChoice(
      `Add ${list.length} images`,
      "Add each one as its own page, or place them all on the page you dropped them on.",
      [
        { id: "pages", label: "Add as pages" },
        { id: "place", label: page > 0 ? `Place on page ${page}` : "Place on this page" },
      ],
    );
    if (answer === "pages") return insertFiles(list);
    if (answer === "place") return addImages(list, point);
    return;
  }

  const what = list.length === 1 ? `“${list[0].name}”` : `${list.length} files`;
  const answer = await askChoice(
    `Add ${what} to this document?`,
    isDocumentDirty()
      ? `Adding puts the new pages at the end. Opening instead closes “${file.name}”, and your changes to it haven’t been downloaded.`
      : `Adding puts the new pages at the end. Opening instead closes “${file.name}”.`,
    [
      { id: "add", label: "Add pages" },
      { id: "open", label: "Open instead", danger: isDocumentDirty() },
    ],
  );
  if (answer === "add") return insertFiles(list);
  if (answer === "open") return openAsDocument(list);
}

/**
 * Fetch a PDF from a URL and open it as the document. Throws on network/CORS
 * failure, a non-OK response, or a non-PDF payload so callers can show a toast.
 * The derived filename is the URL's last path segment (fallback "document.pdf").
 * Resolves false when the user keeps the document that is already open.
 */
export async function openPdfFromUrl(url: string): Promise<boolean> {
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
  // Asked only now that the file is in hand: a bad link shouldn't cost a question.
  if (!(await confirmReplace())) return false;
  useEditorStore.getState().setFile(file);
  return true;
}

type PlacedImage = { dataUrl: string; size: { width: number; height: number } };

/** Where images go without a drop point: the targeted signature zone for the
 * first (fitted to it), otherwise near the page's top left, stepping off any
 * image already in that exact spot. */
function defaultPlacements(images: PlacedImage[]): (ImagePlacement & { pageIndex: number })[] {
  const { edits, selectedPageIndex, signaturePlacement } = useEditorStore.getState();
  const taken = edits
    .filter((e) => e.type === "image" && e.pageIndex === selectedPageIndex)
    .map((e) => ({ x: e.x, y: e.y }));
  return images.map(({ size }, i) => {
    if (signaturePlacement && i === 0) {
      const { pageIndex, x, y, width, height } = signaturePlacement;
      const zone = { id: "placement", kind: "signature" as const, x, y, width, height };
      return { ...resolveImagePlacement(zone, size), pageIndex };
    }
    const placed = resolveImagePlacement(null, size);
    while (taken.some((t) => t.x === placed.x && t.y === placed.y)) {
      placed.x += CASCADE;
      placed.y += CASCADE;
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
  // Another document may have been opened while these were being read.
  if (useEditorStore.getState().file === target) placeImages(images, point);
  const failed = files.length - images.length;
  if (failed) {
    const what = files.length === 1 ? `“${files[0].name}”` : `${failed} of ${files.length} images`;
    useToastStore.getState().addToast(`Couldn’t read ${what}.`, "error");
  }
}

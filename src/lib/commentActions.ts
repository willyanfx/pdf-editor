import { PDFDocument } from "pdf-lib";
import { useEditorStore } from "../store/useEditorStore";
import { useBookmarksUiStore } from "../store/useBookmarksUiStore";
import { useCommentsUiStore } from "../store/useCommentsUiStore";
import { useToastStore } from "../store/useToastStore";
import { downloadText } from "./download";
import { holding } from "./documentHold";
import { isAnnotation, type AnnotationEdit } from "./annotations";
import { sortComments } from "./commentList";
import { askChoice } from "../store/useChoiceStore";
import { viewFrame } from "./pageBox";
import type { XfdfPageSize } from "./xfdf";

/** The visible page order (falls back to natural order before it's seeded). */
function visibleOrder(): number[] {
  const { pageOrder, numPages } = useEditorStore.getState();
  return pageOrder.length ? pageOrder : Array.from({ length: numPages }, (_, i) => i);
}

/** Open the sidebar on the Comments view, optionally opening one thread. */
export function showComments(editId?: string): void {
  if (!useEditorStore.getState().file) return;
  if (editId) useCommentsUiStore.getState().setExpandedId(editId);
  useBookmarksUiStore.getState().showTab("comments");
}

/** Select a mark and scroll its page into view. */
export function goToComment(edit: AnnotationEdit): void {
  const { selectEdit, setSelectedPageIndex, scrollToPage } = useEditorStore.getState();
  selectEdit(edit.id);
  setSelectedPageIndex(edit.pageIndex);
  scrollToPage?.(edit.pageIndex);
}

/** Step to the next (1) or previous (-1) comment in reading order, wrapping
 * round. Starts from the selected comment, else from the page being viewed. */
export function stepComment(delta: 1 | -1): void {
  const { edits, pageOrder, selectedEditId, selectedPageIndex } = useEditorStore.getState();
  const order = visibleOrder();
  const all = sortComments(
    edits.filter(isAnnotation).filter((e) => order.includes(e.pageIndex)),
    "page",
    pageOrder,
  );
  if (!all.length) {
    if (useEditorStore.getState().file) {
      useToastStore.getState().addToast("There are no comments in this document.", "info");
    }
    return;
  }
  const at = all.findIndex((e) => e.id === selectedEditId);
  let next: number;
  if (at >= 0) next = at + delta;
  else {
    const here = order.indexOf(selectedPageIndex);
    const onward = all.findIndex((e) => order.indexOf(e.pageIndex) >= here);
    // Going back from a page starts at the last comment before it.
    next = delta === 1 ? Math.max(0, onward) : (onward < 0 ? all.length : onward) - 1;
  }
  goToComment(all[(next + all.length) % all.length]);
}

/**
 * Flattening draws marks into the page, which leaves nowhere for their written
 * notes and replies to go. Before the first download that would drop some, ask,
 * and remember the answer as the download preference. Resolves false when the
 * user backs out.
 */
export async function confirmNotesKept(): Promise<boolean> {
  const { exportMode, exportModeChosen, setExportMode } = useCommentsUiStore.getState();
  if (exportMode === "native" || exportModeChosen) return true;
  const written = useEditorStore
    .getState()
    .edits.filter(isAnnotation)
    .filter((e) => e.text?.trim() || e.replies?.length).length;
  if (!written) return true;
  const answer = await askChoice(
    written === 1 ? "Keep your note in the PDF?" : `Keep your ${written} notes in the PDF?`,
    "Kept notes can be read and edited in Acrobat, Preview and other PDF apps. Flattening draws the marks into the page and leaves out what you wrote. You can change this later in Settings.",
    [
      { id: "native", label: "Keep notes" },
      { id: "flatten", label: "Flatten" },
    ],
  );
  if (answer !== "native" && answer !== "flatten") return false;
  setExportMode(answer);
  return true;
}

/** Every original page of the open file as it is seen, the way the export places
 * things on it. */
async function readPageSizes(file: File): Promise<XfdfPageSize[]> {
  const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  return doc.getPages().map(viewFrame);
}

/** Download every comment and markup as an .xfdf file. */
export const exportCommentsXfdf = holding("Comments are being exported", async () => {
  const { file, edits } = useEditorStore.getState();
  const toast = useToastStore.getState().addToast;
  if (!file) return;
  if (!edits.some(isAnnotation)) {
    toast("There are no comments to export.", "info");
    return;
  }
  try {
    const [sizes, { exportXfdf }] = await Promise.all([readPageSizes(file), import("./xfdf")]);
    const xml = exportXfdf(edits, {
      pageOrder: visibleOrder(),
      pageSize: (i) => sizes[i],
      fileName: file.name,
    });
    downloadText(xml, file.name.replace(/\.pdf$/i, "") + ".xfdf", "application/vnd.adobe.xfdf");
    toast("Comments exported as XFDF", "success");
  } catch {
    toast("Could not export the comments.", "error");
  }
});

/** Plain-English summary of what an import skipped. */
function describeSkipped(skipped: Record<string, number>): string {
  const parts = Object.entries(skipped).map(([what, n]) => `${n} ${what}`);
  return parts.length ? ` Skipped: ${parts.join(", ")}.` : "";
}

/** Read an .xfdf file and add its comments to the open document (one undo step).
 * Comments already in the document (same id) are left alone, so importing the
 * file you just exported doesn't duplicate everything. */
export const importCommentsXfdf = holding("Comments are being imported", async (xfdfFile: File) => {
  const { file } = useEditorStore.getState();
  const toast = useToastStore.getState().addToast;
  if (!file) return;
  try {
    const [sizes, { importXfdf, mergeImportedComments }, xml] = await Promise.all([
      readPageSizes(file),
      import("./xfdf"),
      xfdfFile.text(),
    ]);
    const { edits, skipped } = importXfdf(xml, {
      pageOrder: visibleOrder(),
      pageSize: (i) => sizes[i],
    });
    const { added, updated, unchanged } = mergeImportedComments(
      useEditorStore.getState().edits,
      edits,
    );
    const tail =
      (unchanged ? ` ${unchanged} already in this document.` : "") + describeSkipped(skipped);
    if (!added.length && !updated.length) {
      toast(`No new comments to import.${tail}`, "info");
      return;
    }
    useEditorStore.getState().applyEditChanges(added, updated);
    const parts = [
      added.length && `Imported ${added.length} comment${added.length === 1 ? "" : "s"}`,
      updated.length && `updated ${updated.length} with new replies or status`,
    ].filter(Boolean);
    const lead = parts.join(", ");
    toast(`${lead.charAt(0).toUpperCase()}${lead.slice(1)}.${tail}`, "success");
    showComments();
  } catch (err) {
    const notXfdf = err instanceof Error && /XFDF|Invalid XML/.test(err.message);
    toast(
      notXfdf ? "That file isn't a valid XFDF comments file." : "Could not import the comments.",
      "error",
    );
  }
});

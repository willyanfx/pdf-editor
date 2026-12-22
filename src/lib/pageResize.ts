import {
  clip,
  concatTransformationMatrix,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  type PDFOperator,
  type PDFPage,
} from "pdf-lib";
import type { Bookmark } from "./bookmarks";
import type { PageOp, PdfEdit } from "../store/useEditorStore";
import { cropToUserSpace, turnedSize, visibleBox, type Insets } from "./pageBox";
import { VIEWER_WIDTH } from "./pdfGeometry";
import { isLandscape, oriented, type PageSize } from "./pageSizes";

/** How an 800px-space position on the old page becomes one on the new page. */
export type EditShift = {
  scale: number;
  dx: number;
  dy: number;
  /** The same move of a height in the page's PDF user space, which bookmarks use. */
  userY: { scale: number; dy: number };
};

/**
 * Give a page a new size, its contents in the middle: scaled to fit, or left at
 * the size they are (and cut off when the page is smaller). `size` is the page as
 * the user sees it, after its own /Rotate and the turn in `op`; a crop in `op` is
 * made real. Returns how the edits on the page have to move.
 */
export function resizePage(
  page: PDFPage,
  size: PageSize,
  { fit, keepOrientation, op }: { fit: boolean; keepOrientation?: boolean; op?: PageOp },
): EditShift {
  const own = page.getRotation().angle;
  const whole = visibleBox(page);
  const crop = op?.crop ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const box = cropToUserSpace(crop, whole, own);
  const turn = own + (op?.rotation ?? 0);
  const wanted = keepOrientation ? oriented(size, isLandscape(turnedSize(box, turn))) : size;
  const sheet = turnedSize(wanted, turn);

  const scale = fit ? Math.min(sheet.width / box.width, sheet.height / box.height) : 1;
  // What the old page's edge hid stays hidden in the new margins.
  return layOut(page, crop, sheet, scale, [
    rectangle(box.x, box.y, box.width, box.height),
    clip(),
    endPath(),
  ]);
}

/**
 * Move a page's edges and leave its contents where they are. `insets` are how far
 * each edge moves in, in the viewer's 800px space before any turn made there;
 * negative moves it out, which brings back what a smaller page had cut off.
 */
export function reframePage(page: PDFPage, insets: Insets): EditShift {
  const box = cropToUserSpace(insets, visibleBox(page), page.getRotation().angle);
  return layOut(page, insets, { width: box.width, height: box.height }, 1, []);
}

/** Put the part of the page inside `insets` in the middle of a new sheet (sized
 * before the page's own turn), at `scale`. `start` is run ahead of its contents. */
function layOut(
  page: PDFPage,
  insets: Insets,
  sheet: PageSize,
  scale: number,
  start: PDFOperator[],
): EditShift {
  const own = page.getRotation().angle;
  const whole = visibleBox(page);
  const box = cropToUserSpace(insets, whole, own);
  const tx = (sheet.width - box.width * scale) / 2 - box.x * scale;
  const ty = (sheet.height - box.height * scale) / 2 - box.y * scale;

  wrapContents(page, [
    pushGraphicsState(),
    concatTransformationMatrix(scale, 0, 0, scale, tx, ty),
    ...start,
  ]);
  moveAnnotations(page, scale, tx, ty);
  page.setMediaBox(0, 0, sheet.width, sheet.height);
  page.setCropBox(0, 0, sheet.width, sheet.height);
  for (const name of ["TrimBox", "BleedBox", "ArtBox", "Thumb"]) {
    page.node.delete(PDFName.of(name));
  }

  // The same move in the viewer's space: after the page's own turn, 800px wide.
  const seen = turnedSize(box, own);
  const seenSheet = turnedSize(sheet, own);
  const toPx = VIEWER_WIDTH / seenSheet.width;
  const pxScale = (turnedSize(whole, own).width / VIEWER_WIDTH) * scale * toPx;
  return {
    userY: { scale, dy: ty },
    scale: pxScale,
    dx: ((seenSheet.width - seen.width * scale) / 2) * toPx - insets.left * pxScale,
    dy: ((seenSheet.height - seen.height * scale) / 2) * toPx - insets.top * pxScale,
  };
}

/** A page's size as the user sees it, with the turn and crop in `op`. */
export function seenSize(page: PDFPage, op?: PageOp): PageSize {
  const own = page.getRotation().angle;
  const whole = visibleBox(page);
  const box = op?.crop ? cropToUserSpace(op.crop, whole, own) : whole;
  return turnedSize(box, own + (op?.rotation ?? 0));
}

/** Run `before` ahead of the page's contents, and restore the state after them.
 * Builds a new array: the old one may belong to another page as well. */
function wrapContents(page: PDFPage, before: Parameters<typeof page.pushOperators>): void {
  const { context } = page.doc;
  const current = page.node.get(PDFName.of("Contents"));
  if (!current) return;
  const list = page.node.lookup(PDFName.of("Contents"));
  const streams = list instanceof PDFArray ? list.asArray() : [current];
  page.node.set(
    PDFName.of("Contents"),
    context.obj([
      context.register(context.contentStream(before)),
      ...streams,
      context.register(context.contentStream([popGraphicsState()])),
    ]),
  );
}

/** Annotation entries that hold page positions, as flat x, y, x, y… lists. */
const POSITION_KEYS = ["Rect", "QuadPoints", "L", "Vertices", "CL"].map((k) => PDFName.of(k));

/** Links, form fields and comments keep their place on the contents. Their
 * appearance is drawn to fill their Rect, so it scales along with it. */
function moveAnnotations(page: PDFPage, scale: number, tx: number, ty: number): void {
  const { context } = page.doc;
  const moved = (list: PDFArray) =>
    context.obj(
      list.asArray().map((item, i) => {
        const value = context.lookup(item);
        if (!(value instanceof PDFNumber)) return item;
        return PDFNumber.of(value.asNumber() * scale + (i % 2 === 0 ? tx : ty));
      }),
    );
  const annots = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
  for (let i = 0; i < (annots?.size() ?? 0); i++) {
    const annot = annots!.lookup(i);
    if (!(annot instanceof PDFDict)) continue;
    for (const key of POSITION_KEYS) {
      const list = annot.lookup(key);
      if (list instanceof PDFArray) annot.set(key, moved(list));
    }
    const strokes = annot.lookup(PDFName.of("InkList"));
    if (strokes instanceof PDFArray) {
      annot.set(
        PDFName.of("InkList"),
        context.obj(
          strokes.asArray().map((s) => {
            const stroke = context.lookup(s);
            return stroke instanceof PDFArray ? moved(stroke) : s;
          }),
        ),
      );
    }
  }
}

/** Keep bookmarks pointing at the same place on the pages that were resized. */
export function shiftBookmarks(tree: Bookmark[], shifts: Map<number, EditShift>): Bookmark[] {
  return tree.map((b) => {
    const moved = b.pageIndex === null ? undefined : shifts.get(b.pageIndex)?.userY;
    return {
      ...b,
      ...(moved && b.top !== undefined && { top: b.top * moved.scale + moved.dy }),
      children: shiftBookmarks(b.children, shifts),
    };
  });
}

/** Move an edit along with the contents of its resized page. */
export function shiftEdit(edit: PdfEdit, { scale, dx, dy }: EditShift): PdfEdit {
  const rect = <T extends { x: number; y: number; width: number; height: number }>(r: T): T => ({
    ...r,
    x: r.x * scale + dx,
    y: r.y * scale + dy,
    width: r.width * scale,
    height: r.height * scale,
  });
  // A note's pin is a marker, the same size on any page.
  if (edit.type === "comment") {
    return { ...edit, x: edit.x * scale + dx, y: edit.y * scale + dy };
  }
  const next = rect(edit);
  if ("coverRect" in next && next.coverRect) next.coverRect = rect(next.coverRect);
  if ("points" in next && next.points) {
    next.points = next.points.map((p) => ({ x: p.x * scale, y: p.y * scale }));
  }
  if (next.type === "rectangle") next.strokeWidth = (next.strokeWidth ?? 1) * scale;
  else if ("strokeWidth" in next) next.strokeWidth *= scale;
  if (next.type === "text") {
    next.fontSize *= scale;
    next.runs = next.runs.map((r) => (r.fontSize ? { ...r, fontSize: r.fontSize * scale } : r));
  }
  return next;
}

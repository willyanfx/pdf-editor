/** Where things end up, read back by pdf.js as the viewer shows them. */
import { beforeAll, expect, test } from "vite-plus/test";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PDFArray, PDFDict, PDFDocument, PDFName, StandardFonts, degrees } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { exportEditedPdf } from "./exportPdf";
import { cropToUserSpace } from "./pageBox";
import { reframePage, resizePage, seenSize, shiftBookmarks, shiftEdit } from "./pageResize";
import { inUnit, oriented, presetOf } from "./pageSizes";
import { VIEWER_WIDTH } from "./pdfGeometry";
import { makeTextEdit, useEditorStore, type PageOp, type PdfEdit } from "../store/useEditorStore";

type PdfJsModule = {
  getDocument(params: Record<string, unknown>): { promise: Promise<PDFDocumentProxy> };
};
const pdfjsPath = createRequire(import.meta.url).resolve("pdfjs-dist/legacy/build/pdf.mjs");
const standardFontDataUrl = path.resolve(path.dirname(pdfjsPath), "../../standard_fonts") + "/";
let pdfjs: PdfJsModule;
beforeAll(async () => {
  pdfjs = (await import(/* @vite-ignore */ pathToFileURL(pdfjsPath).href)) as PdfJsModule;
});

/** The first page as a viewer shows it: its size, and where the word "mark" is, in points. */
async function seen(bytes: Uint8Array) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), standardFontDataUrl }).promise;
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  const item = items.find((i) => "str" in i && i.str.includes("mark")) as {
    transform: number[];
  };
  const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
  return { width: viewport.width, height: viewport.height, x, y };
}

/** A page with an offset crop box, its own turn, a word and a link on the word. */
async function source(rotation: number): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([700, 900]);
  page.setCropBox(50, 60, 600, 800);
  page.setRotation(degrees(rotation));
  page.drawText("mark", {
    x: 300,
    y: 500,
    size: 12,
    font: await doc.embedFont(StandardFonts.Helvetica),
  });
  page.node.set(
    PDFName.of("Annots"),
    doc.context.obj([
      doc.context.register(
        doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [300, 500, 340, 512] }),
      ),
    ]),
  );
  return doc;
}

const crop = { top: 80, right: 40, bottom: 120, left: 100 };
const file = async (doc: PDFDocument) =>
  new File([(await doc.save()).slice()], "a.pdf", { type: "application/pdf" });
const turns = [0, 90, 180, 270];

test.each(turns)("a crop keeps the part that was picked on a page turned %i°", async (own) => {
  const doc = await source(own);
  const before = await seen(await doc.save());
  const toPoints = before.width / VIEWER_WIDTH;
  const after = await seen(
    await exportEditedPdf(await file(doc), [], { pageOps: [{ pageIndex: 0, rotation: 0, crop }] }),
  );
  expect(after.width).toBeCloseTo(before.width - (crop.left + crop.right) * toPoints, 1);
  expect(after.height).toBeCloseTo(before.height - (crop.top + crop.bottom) * toPoints, 1);
  expect(after.x).toBeCloseTo(before.x - crop.left * toPoints, 1);
  expect(after.y).toBeCloseTo(before.y - crop.top * toPoints, 1);
});

test.each(turns)("rotating right adds to the page's own turn of %i°", async (own) => {
  const doc = await source(own);
  const before = await seen(await doc.save());
  const bytes = await exportEditedPdf(await file(doc), [], {
    pageOps: [{ pageIndex: 0, rotation: 90 }],
  });
  const after = await seen(bytes);
  expect(after.width).toBeCloseTo(before.height, 1);
  expect(after.x).toBeCloseTo(before.height - before.y, 1);
  expect(after.y).toBeCloseTo(before.x, 1);
});

const cases = turns.flatMap((own) =>
  [0, 90].flatMap((turn) =>
    [undefined, crop].flatMap((c) => [true, false].map((fit) => ({ own, turn, crop: c, fit }))),
  ),
);
test.each(cases)("a resized page: %o", async ({ own, turn, crop: c, fit }) => {
  const doc = await source(own);
  const before = await seen(await doc.save());
  const page = doc.getPage(0);
  const op: PageOp = { pageIndex: 0, rotation: turn, crop: c };
  const size = { width: 500, height: 1000 };
  const shift = resizePage(page, size, { fit, op });
  // The size asked for is the one seen, turn included; the crop is spent.
  const sized = seenSize(page, { ...op, crop: undefined });
  expect(sized.width).toBeCloseTo(500);
  expect(sized.height).toBeCloseTo(1000);

  // An edit sitting on the word is still on it, in the viewer's 800px space.
  const after = await seen(await doc.save());
  const px = (p: { x: number; y: number; width: number }) => ({
    x: (p.x * VIEWER_WIDTH) / p.width,
    y: (p.y * VIEWER_WIDTH) / p.width,
  });
  const edit = shiftEdit(
    makeTextEdit({ pageIndex: 0, width: 90, height: 20, ...px(before) }),
    shift,
  );
  expect(edit.x).toBeCloseTo(px(after).x, 1);
  expect(edit.y).toBeCloseTo(px(after).y, 1);

  // So is the link.
  const link = page.node.Annots()!.lookup(0, PDFDict);
  const rect = link.lookup(PDFName.of("Rect"), PDFArray).asRectangle();
  const viewport = (
    await (
      await pdfjs.getDocument({ data: await doc.save(), standardFontDataUrl }).promise
    ).getPage(1)
  ).getViewport({ scale: 1 });
  const [lx, ly] = viewport.convertToViewportPoint(rect.x, rect.y);
  expect(lx).toBeCloseTo(after.x, 1);
  expect(ly).toBeCloseTo(after.y, 1);
});

test.each(turns)("moving a page's edges leaves its contents in place, turned %i°", async (own) => {
  const doc = await source(own);
  const page = doc.getPage(0);
  const before = await seen(await doc.save());
  const insets = { top: -80, right: 40, bottom: -10, left: -100 };
  const shift = reframePage(page, insets);
  const after = await seen(await doc.save());
  const toPoints = before.width / VIEWER_WIDTH;
  expect(after.width).toBeCloseTo(before.width + 60 * toPoints, 1);
  expect(after.height).toBeCloseTo(before.height + 90 * toPoints, 1);
  expect(after.x).toBeCloseTo(before.x + 100 * toPoints, 1);
  expect(after.y).toBeCloseTo(before.y + 80 * toPoints, 1);
  const edit = shiftEdit(
    makeTextEdit({
      pageIndex: 0,
      width: 90,
      height: 20,
      x: before.x / toPoints,
      y: before.y / toPoints,
    }),
    shift,
  );
  expect(edit.x).toBeCloseTo((after.x * VIEWER_WIDTH) / after.width, 1);
  expect(edit.y).toBeCloseTo((after.y * VIEWER_WIDTH) / after.width, 1);
});

test("every kind of edit moves with the page, box, cover, strokes and all", async () => {
  const box = { pageIndex: 0, x: 100, y: 200, width: 60, height: 40 };
  const points = [
    { x: 0, y: 0 },
    { x: 60, y: 40 },
  ];
  const ink = { ...box, id: "i", type: "ink" as const, points, color: "#000000", strokeWidth: 4 };
  const coverRect = { x: 100, y: 200, width: 60, height: 40 };
  const text = { ...makeTextEdit(box), fontSize: 20, coverRect };
  text.runs = [{ text: "a", fontSize: 10 }, { text: "b" }];
  const edits: PdfEdit[] = [
    text,
    { ...box, id: "p", type: "image", dataUrl: "", coverRect },
    { ...box, id: "h", type: "highlight", color: "#000000" },
    { ...box, id: "r", type: "rectangle", strokeWidth: 4 },
    ink,
    { ...ink, id: "l", type: "line" },
    { ...ink, id: "o", type: "oval", points: undefined },
    { ...box, id: "s", type: "stamp", stamp: "Draft", label: "DRAFT", color: "#000000" },
    { ...box, id: "x", type: "redact" },
  ];
  const doc = await source(0);
  // Twice as wide, with the old page 800px in: half the scale, 400px across.
  const shift = reframePage(doc.getPage(0), { left: -800, right: 0, top: -100, bottom: 0 });
  const moved = { x: 450, y: 150, width: 30, height: 20 };
  for (const edit of edits) expect(shiftEdit(edit, shift)).toMatchObject(moved);
  expect(shiftEdit(ink, shift)).toMatchObject({
    strokeWidth: 2,
    points: [
      { x: 0, y: 0 },
      { x: 30, y: 20 },
    ],
  });
  expect(shiftEdit(text, shift)).toMatchObject({
    fontSize: 10,
    coverRect: moved,
    runs: [{ fontSize: 5 }, { text: "b" }],
  });
  expect(shiftEdit(edits[1], shift)).toMatchObject({ coverRect: moved });
  // A note's pin keeps its size.
  const note: PdfEdit = { ...box, id: "c", type: "comment", text: "", color: "#000000" };
  expect(shiftEdit(note, shift)).toMatchObject({ x: 450, y: 150, width: 60, height: 40 });
});

test("bookmarks keep their place on a resized page", async () => {
  const doc = await source(0);
  const shift = resizePage(doc.getPage(0), { width: 1200, height: 1600 }, { fit: true });
  const mark = { id: "a", title: "A", pageIndex: 0, top: 500, children: [] };
  const [here, there] = shiftBookmarks(
    [
      { ...mark, children: [mark] },
      { ...mark, pageIndex: 1 },
    ],
    new Map([[0, shift]]),
  );
  // The word drawn at y 500 is now this far up the page, whose origin is at 0.
  const word = await seen(await doc.save());
  expect(here.top).toBeCloseTo(word.height - word.y, 1);
  expect(here.children[0].top).toBeCloseTo(here.top!, 5);
  expect(there.top).toBe(500);
});

test("contents that are kept at their size do not grow", async () => {
  const doc = await source(0);
  const shift = resizePage(doc.getPage(0), { width: 1200, height: 1600 }, { fit: false });
  expect(shift.scale).toBeCloseTo(0.5);
  expect((await seen(await doc.save())).x).toBeCloseTo(300 - 50 + 300, 1);
});

test("the crop maps to the right sides whatever the turn", () => {
  const box = { x: 10, y: 20, width: 800, height: 400 };
  const top = { top: 100, right: 0, bottom: 0, left: 0 };
  expect(cropToUserSpace(top, box, 0)).toEqual({ x: 10, y: 20, width: 800, height: 300 });
  expect(cropToUserSpace(top, box, 90)).toEqual({ x: 60, y: 20, width: 750, height: 400 });
  expect(cropToUserSpace(top, box, 180)).toEqual({ x: 10, y: 120, width: 800, height: 300 });
  expect(cropToUserSpace(top, box, 270)).toEqual({ x: 10, y: 20, width: 750, height: 400 });
});

test("page sizes are recognized and shown in either unit", () => {
  expect(presetOf({ width: 792, height: 612 })).toBe("letter");
  expect(presetOf({ width: 595, height: 842 })).toBe("a4");
  expect(presetOf({ width: 500, height: 500 })).toBeNull();
  expect(inUnit(612, "in")).toBe("8.5");
  expect(inUnit(595.28, "mm")).toBe("210");
  expect(oriented({ width: 612, height: 792 }, true)).toEqual({ width: 792, height: 612 });
});

test("resizing in the editor moves the edits, uses up the crop, and undoes in one step", async () => {
  const doc = await source(0);
  doc.addPage([612, 792]);
  const store = () => useEditorStore.getState();
  store().setFile(await file(doc));
  store().setNumPages(2);
  store().setPageOp(0, { crop });
  const mine = makeTextEdit({ pageIndex: 0, x: 200, y: 300, width: 90, height: 20 });
  const other = makeTextEdit({ pageIndex: 1, x: 200, y: 300, width: 90, height: 20 });
  store().addEdits([mine, other]);
  const before = { file: store().file, edits: store().edits };

  expect(await store().resizePages([0], { width: 1000, height: 500 }, { fit: true })).toBe(true);
  const [a, b] = store().edits;
  expect(a.x).not.toBe(200);
  expect(b).toEqual(other);
  expect(store().pageOps).toEqual([{ pageIndex: 0, rotation: 0, crop: undefined }]);
  const saved = await PDFDocument.load(await store().file!.arrayBuffer());
  expect(saved.getPage(0).getSize()).toEqual({ width: 1000, height: 500 });
  expect(saved.getPage(1).getSize()).toEqual({ width: 612, height: 792 });

  store().undo();
  expect(store().file).toBe(before.file);
  expect(store().edits).toEqual(before.edits);
  expect(store().pageOps[0].crop).toEqual(crop);
});

test("pages can keep the way they are turned when they all get one size", async () => {
  const doc = await PDFDocument.create();
  doc.addPage([800, 500]);
  doc.addPage([500, 800]);
  for (const page of doc.getPages()) {
    resizePage(page, { width: 612, height: 792 }, { fit: true, keepOrientation: true });
  }
  expect(doc.getPage(0).getSize()).toEqual({ width: 792, height: 612 });
  expect(doc.getPage(1).getSize()).toEqual({ width: 612, height: 792 });
});

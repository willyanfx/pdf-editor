/**
 * Pages that carry their own /Rotate or a crop box away from the origin (phone
 * scans, pages cropped elsewhere). The viewer shows them upright, so whatever is
 * added has to come out exactly as it does on a plain page of the same size.
 */
import { beforeAll, expect, test } from "vite-plus/test";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PDFArray, PDFDict, PDFDocument, PDFName, degrees, type PDFNumber } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { exportEditedPdf, type ExportOptions } from "./exportPdf";
import { encodePng } from "./pngEncode";
import { viewFrame } from "./pageBox";
import { exportXfdf, importXfdf } from "./xfdf";
import { makeTextEdit, type PdfEdit } from "../store/useEditorStore";

type LoadingTask = { promise: Promise<PDFDocumentProxy>; destroy(): Promise<void> };
type PdfJsModule = { getDocument(params: Record<string, unknown>): LoadingTask };
type NapiCanvas = {
  getContext(kind: "2d"): {
    fillStyle: string;
    fillRect(x: number, y: number, w: number, h: number): void;
    getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
  };
};
const pdfjsPath = createRequire(import.meta.url).resolve("pdfjs-dist/legacy/build/pdf.mjs");
const standardFontDataUrl = path.resolve(path.dirname(pdfjsPath), "../../standard_fonts") + "/";
let pdfjs: PdfJsModule;
let createCanvas: (w: number, h: number) => NapiCanvas;
let picture: string;

beforeAll(async () => {
  pdfjs = (await import(/* @vite-ignore */ pathToFileURL(pdfjsPath).href)) as PdfJsModule;
  createCanvas = (
    createRequire(pdfjsPath)("@napi-rs/canvas") as { createCanvas: typeof createCanvas }
  ).createCanvas;
  // Red over blue, so an upside-down picture shows.
  const png = await encodePng({
    width: 1,
    height: 2,
    rgba: new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255]),
    hasAlpha: false,
  });
  picture = `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
});

/** A blank page seen as 400 × 300 points, however it is turned and cropped. */
async function page(own: number, offset: boolean): Promise<File> {
  const doc = await PDFDocument.create();
  const [w, h] = own % 180 === 0 ? [400, 300] : [300, 400];
  const p = doc.addPage(offset ? [w + 120, h + 90] : [w, h]);
  if (offset) p.setCropBox(50, 70, w, h);
  p.setRotation(degrees(own));
  return new File([(await doc.save()).slice()], "page.pdf", { type: "application/pdf" });
}

async function render(bytes: Uint8Array) {
  const task = pdfjs.getDocument({ data: bytes.slice(), standardFontDataUrl });
  try {
    const shown = await (await task.promise).getPage(1);
    const viewport = shown.getViewport({ scale: 2 });
    const canvas = createCanvas(viewport.width, viewport.height);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, viewport.width, viewport.height);
    await shown.render({
      canvas: canvas as unknown as HTMLCanvasElement,
      viewport,
      intent: "print",
    }).promise;
    const { data } = ctx.getImageData(0, 0, viewport.width, viewport.height);
    return { width: viewport.width, height: viewport.height, data };
  } finally {
    await task.destroy();
  }
}

type Image = Awaited<ReturnType<typeof render>>;

/** How many pixels are clearly different, and how many have anything on them. */
function compare(a: Image, b: Image) {
  expect([a.width, a.height]).toEqual([b.width, b.height]);
  let different = 0;
  let inked = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const off = [0, 1, 2].map((c) => Math.abs(a.data[i + c] - b.data[i + c]));
    if (Math.max(...off) > 40) different++;
    if (Math.min(b.data[i], b.data[i + 1], b.data[i + 2]) < 200) inked++;
  }
  return { different, inked };
}

const at = (id: string, x: number, y: number, width: number, height: number) => ({
  id,
  pageIndex: 0,
  x,
  y,
  width,
  height,
});
const mark = { color: "#d6336c", strokeWidth: 4 };

function everything(): Record<string, PdfEdit> {
  const text = makeTextEdit({ pageIndex: 0, x: 30, y: 20, width: 200, height: 60 });
  const points = [
    { x: 5, y: 5 },
    { x: 80, y: 30 },
    { x: 20, y: 50 },
  ];
  return {
    text: { ...text, fontSize: 28 },
    replacedText: {
      ...text,
      id: "cover",
      origin: "existing",
      x: 300,
      y: 90,
      coverColor: "#99e9f2",
      coverRect: { x: 280, y: 20, width: 120, height: 40 },
    },
    image: { ...at("image", 450, 20, 60, 120), type: "image", dataUrl: picture },
    rectangle: { ...at("rect", 560, 30, 100, 50), type: "rectangle", ...mark },
    highlight: { ...at("hl", 30, 160, 150, 30), type: "highlight", color: "#ffd43b" },
    underline: { ...at("ul", 30, 210, 150, 30), type: "underline", color: "#1971c2" },
    strikeout: { ...at("so", 30, 260, 150, 30), type: "strikeout", color: "#e03131" },
    ink: { ...at("ink", 220, 180, 90, 60), type: "ink", points, ...mark },
    arrow: { ...at("arrow", 340, 180, 90, 60), type: "arrow", points: points.slice(0, 2), ...mark },
    polygon: { ...at("poly", 460, 180, 90, 60), type: "polygon", points, ...mark },
    oval: { ...at("oval", 220, 280, 120, 50), type: "oval", ...mark },
    cloud: { ...at("cloud", 380, 280, 140, 70), type: "cloud", ...mark },
    stamp: {
      ...at("stamp", 560, 280, 160, 50),
      type: "stamp",
      stamp: "Draft",
      label: "DRAFT",
      color: "#2f9e44",
    },
    note: { ...at("note", 60, 400, 24, 24), type: "comment", text: "Hi", color: "#fab005" },
  };
}

const pages = [90, 180, 270]
  .flatMap((own) => [false, true].map((offset) => ({ own, offset })))
  .concat({ own: 0, offset: true });

for (const annotations of ["flatten", "native"] as const) {
  test.each(pages)(
    `everything added comes out where it was put, ${annotations}: %o`,
    async ({ own, offset }) => {
      const [turned, plain] = [await page(own, offset), await page(0, false)];
      for (const [name, edit] of Object.entries(everything())) {
        // Viewers keep a note's icon upright themselves; checked below.
        if (name === "note" && annotations === "native") continue;
        const options: ExportOptions = { annotations };
        const result = compare(
          await render(await exportEditedPdf(turned, [edit], options)),
          await render(await exportEditedPdf(plain, [edit], options)),
        );
        expect(result.inked, name).toBeGreaterThan(20);
        // Edges may be smoothed a little differently when drawn sideways.
        expect(result.different, name).toBeLessThan(result.inked * 0.1);
      }
    },
  );
}

test.each(pages)("a native note is pinned by its top left corner: %o", async ({ own, offset }) => {
  const { note } = everything();
  const bytes = await exportEditedPdf(await page(own, offset), [note], { annotations: "native" });
  const task = pdfjs.getDocument({ data: bytes.slice(), standardFontDataUrl });
  const shown = await (await task.promise).getPage(1);
  const [annotation] = await shown.getAnnotations();
  // A NoRotate annotation hangs from its rectangle's upper left corner in the file.
  const [x1, , , y2] = annotation.rect as number[];
  const [x, y] = shown.getViewport({ scale: 2 }).convertToViewportPoint(x1, y2);
  expect(x).toBeCloseTo(note.x, 1);
  expect(y).toBeCloseTo(note.y, 1);
  await task.destroy();
});

test.each(["flatten", "native"] as const)(
  "a turn and a crop made here still apply on top of the page's own, %s",
  async (annotations) => {
    const crop = { top: 40, right: 30, bottom: 20, left: 10 };
    const options: ExportOptions = {
      annotations,
      pageOps: [{ pageIndex: 0, rotation: 90, crop }],
    };
    const { note, ...rest } = everything();
    const edits = annotations === "native" ? Object.values(rest) : [...Object.values(rest), note];
    const result = compare(
      await render(await exportEditedPdf(await page(270, true), edits, options)),
      await render(await exportEditedPdf(await page(0, false), edits, options)),
    );
    expect(result.different).toBeLessThan(result.inked * 0.1);
  },
);

test("the comparison notices anything that is out of place", async () => {
  const blank = await page(0, false);
  for (const [name, edit] of Object.entries(everything())) {
    const result = compare(
      await render(await exportEditedPdf(blank, [{ ...edit, x: edit.x + 50 }])),
      await render(await exportEditedPdf(blank, [edit])),
    );
    // The cover over replaced words stays put, so little of that one moves.
    expect(result.different, name).toBeGreaterThan(
      name === "replacedText" ? 100 : result.inked * 0.1,
    );
  }
});

test.each(pages)(
  "a comments file matches the PDF and comes back unmoved: %o",
  async ({ own, offset }) => {
    const file = await page(own, offset);
    const { text: _t, replacedText: _r, image: _i, ...marks } = everything();
    const edits = Object.values(marks);
    const frame = viewFrame((await PDFDocument.load(await file.arrayBuffer())).getPage(0));
    const options = { pageOrder: [0], pageSize: () => frame };
    const xml = exportXfdf(edits, options);

    const back = importXfdf(xml, options).edits;
    expect(back.map((e) => e.id)).toEqual(edits.map((e) => e.id));
    for (const [i, edit] of edits.entries()) {
      expect(Math.abs(back[i].x - edit.x), edit.id).toBeLessThan(12); // lines are re-boxed
      expect(Math.abs(back[i].y - edit.y), edit.id).toBeLessThan(12);
      if ("points" in edit) continue;
      expect(back[i].x, edit.id).toBeCloseTo(edit.x, 1);
      expect(back[i].y, edit.id).toBeCloseTo(edit.y, 1);
    }

    // Other apps read both, so they have to say the same thing.
    const pdf = await PDFDocument.load(
      await exportEditedPdf(file, edits, { annotations: "native" }),
    );
    const annots = pdf.getPage(0).node.Annots()!;
    const numbers = (id: string, key: string) => {
      const dict = annots.lookup(
        edits.findIndex((e) => e.id === id),
        PDFDict,
      );
      return dict
        .lookup(PDFName.of(key), PDFArray)
        .asArray()
        .map((n) => (n as PDFNumber).asNumber());
    };
    const attr = (id: string, key: string) =>
      new RegExp(`<[^>]*name="${id}"[^>]*>`)
        .exec(xml)![0]
        .match(new RegExp(` ${key}="([^"]*)"`))![1]
        .split(",")
        .map(Number);
    const same = (a: number[], b: number[]) => {
      expect(a).toHaveLength(b.length);
      a.forEach((n, i) => expect(n).toBeCloseTo(b[i], 2));
    };
    same(attr("hl", "coords"), numbers("hl", "QuadPoints"));
    same(attr("oval", "rect"), numbers("oval", "Rect"));
    same([...attr("arrow", "start"), ...attr("arrow", "end")], numbers("arrow", "L"));
    const [xmlNote, pdfNote] = [attr("note", "rect"), numbers("note", "Rect")];
    same([xmlNote[0], xmlNote[3]], [pdfNote[0], pdfNote[3]]);
  },
);

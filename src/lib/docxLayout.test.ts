import { expect, test } from "vite-plus/test";
import { PDFDocument } from "pdf-lib";
import {
  FALLBACK_FAMILY,
  assembleDocxPdf,
  classifyFace,
  fontAliasCss,
  groupWordsIntoRuns,
  pdfjsReadsRtl,
  withFallbackFamily,
  type WordBox,
} from "./docxLayout";

/** Minimal valid JPEG (SOI + SOF0, 1×1 RGB) that pdf-lib's JpegEmbedder accepts. */
// prettier-ignore
const JPEG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x01, 0x00, 0x01, 0x03,
  0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
]);

const SANS = { family: "sans", bold: false, italic: false } as const;

test("fontAliasCss maps Office fonts to local first, then a metric-compatible clone", () => {
  const css = fontAliasCss();
  expect(css).toMatch(
    /font-family:"Calibri";[^}]*src:local\("Calibri"\),url\("[^"]*Carlito-Regular\.ttf"\)/,
  );
  expect(css).toMatch(/font-family:"Cambria";[^}]*Caladea-Bold\.ttf/);
  expect(css).toMatch(/font-family:"Times New Roman";[^}]*ofl\/tinos\/Tinos-Italic\.ttf/);
  expect(css).toContain(`font-family:"${FALLBACK_FAMILY}"`);
});

test("withFallbackFamily appends the fallback once and leaves generic stacks alone", () => {
  expect(withFallbackFamily("Calibri")).toBe(`Calibri, ${FALLBACK_FAMILY}`);
  expect(withFallbackFamily("var(--docx-minorHAnsi-font)")).toBe(
    `var(--docx-minorHAnsi-font), ${FALLBACK_FAMILY}`,
  );
  const once = withFallbackFamily("'Segoe UI'");
  expect(withFallbackFamily(once)).toBe(once);
  expect(withFallbackFamily("Georgia, serif")).toBe("Georgia, serif");
  expect(withFallbackFamily("")).toBe("");
});

test("classifyFace picks serif / mono / sans from the first family and reads weight and style", () => {
  expect(classifyFace('Cambria, "DocxFallback"', "400", "normal")).toEqual({
    family: "serif",
    bold: false,
    italic: false,
  });
  expect(classifyFace('"Courier New"', "700", "italic")).toEqual({
    family: "mono",
    bold: true,
    italic: true,
  });
  // "sans-serif" must not read as serif.
  expect(classifyFace("Calibri, sans-serif", "bold", "normal")).toEqual({
    family: "sans",
    bold: true,
    italic: false,
  });
});

test("groupWordsIntoRuns merges same-line words, keeps inner spacing, and splits on wrap", () => {
  const data = "Hello  big world again";
  const w = (start: number, end: number, left: number, top: number): WordBox => ({
    start,
    end,
    left,
    top,
    right: left + (end - start) * 6,
    bottom: top + 14,
  });
  const words = [w(0, 5, 10, 100), w(7, 10, 52, 100), w(11, 16, 76, 100), w(17, 22, 10, 118)];
  const runs = groupWordsIntoRuns(data, words, 12, SANS);
  expect(runs.map((r) => r.text)).toEqual(["Hello  big world", "again"]);
  expect(runs[0]).toMatchObject({ left: 10, top: 100, width: 96, height: 14 });
  expect(runs[1]).toMatchObject({ left: 10, top: 118 });
});

test("assembleDocxPdf sizes pages from CSS px and writes an invisible, extractable text layer", async () => {
  const bytes = await assembleDocxPdf([
    {
      widthPx: 816,
      heightPx: 1056,
      image: { bytes: JPEG, type: "jpeg" },
      runs: [
        {
          text: "Quarterly review",
          left: 96,
          top: 96,
          width: 150,
          height: 18,
          fontSize: 14.67,
          face: SANS,
        },
        {
          text: "Bold heading",
          left: 96,
          top: 130,
          width: 120,
          height: 22,
          fontSize: 18,
          face: { ...SANS, bold: true },
        },
        // Characters the standard fonts can't encode use the glyphless fonts.
        { text: "日本語", left: 96, top: 160, width: 40, height: 18, fontSize: 14, face: SANS },
        {
          text: "Москва 2017 — 𝛑",
          left: 96,
          top: 190,
          width: 90,
          height: 18,
          fontSize: 14,
          face: SANS,
        },
      ],
    },
  ]);
  const doc = await PDFDocument.load(bytes);
  const [page] = doc.getPages();
  expect(page.getWidth()).toBeCloseTo(612);
  expect(page.getHeight()).toBeCloseTo(792);

  // pdf.js must extract the invisible runs at the on-screen width (the
  // text matrix stretches the standard font to match the raster).
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false });
  const pdf = await task.promise;
  const text = await (await pdf.getPage(1)).getTextContent();
  const items = text.items.filter((i) => "str" in i && i.str.trim()) as {
    str: string;
    width: number;
    transform: number[];
  }[];
  expect(items.map((i) => i.str)).toEqual([
    "Quarterly review",
    "Bold heading",
    "日本語",
    "Москва 2017 — 𝛑",
  ]);
  expect(items[0].width).toBeCloseTo(150 * 0.75, 0);
  // Baseline sits ~79% down the 18px line box: 792 − (96 + 18·0.79)·0.75.
  expect(items[0].transform[5]).toBeCloseTo(792 - (96 + 18 * 0.79) * 0.75, 0);
  // A glyphless run spans its on-screen width too.
  expect(items[3].width).toBeCloseTo(90 * 0.75, 0);
  await task.destroy();
});

test("assembleDocxPdf starts a new glyphless font past 256 distinct characters", async () => {
  const cjk = Array.from({ length: 300 }, (_, i) => String.fromCodePoint(0x4e00 + i)).join("");
  const bytes = await assembleDocxPdf([
    {
      widthPx: 816,
      heightPx: 1056,
      image: { bytes: JPEG, type: "jpeg" },
      runs: [{ text: cjk, left: 0, top: 96, width: 800, height: 18, fontSize: 14, face: SANS }],
    },
  ]);
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false });
  const text = await (await (await task.promise).getPage(1)).getTextContent();
  const str = text.items.map((i) => ("str" in i ? i.str : "")).join("");
  expect(str).toBe(cjk);
  await task.destroy();
});

test("pdfjsReadsRtl mirrors pdf.js's bidi threshold", () => {
  expect(pdfjsReadsRtl("Hello world")).toBe(false);
  expect(pdfjsReadsRtl("مرحبا بالعالم")).toBe(true);
  expect(pdfjsReadsRtl("A long English sentence with one word عربي")).toBe(false);
  expect(pdfjsReadsRtl("ab ع")).toBe(true); // short text: any RTL character
});

test("right-to-left lines survive the round trip through pdf.js in logical order", async () => {
  // Logical order "مرحبا بالعالم 2017", laid out right to left.
  const data = "مرحبا بالعالم 2017";
  const words: WordBox[] = [
    { start: 0, end: 5, left: 300, top: 100, right: 350, bottom: 118 },
    { start: 6, end: 13, left: 220, top: 100, right: 294, bottom: 118 },
    { start: 14, end: 18, left: 180, top: 100, right: 214, bottom: 118 },
  ];
  const runs = groupWordsIntoRuns(data, words, 16, SANS);
  expect(runs).toHaveLength(1);
  expect(runs[0].left).toBe(180);
  expect(runs[0].width).toBe(170);

  const bytes = await assembleDocxPdf([
    { widthPx: 816, heightPx: 1056, image: { bytes: JPEG, type: "jpeg" }, runs },
  ]);
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false });
  const text = await (await (await task.promise).getPage(1)).getTextContent();
  const str = text.items.map((i) => ("str" in i ? i.str : "")).join("");
  expect(str).toBe(data);
  await task.destroy();
});

test("left-to-right lines keep their runs and spacing", () => {
  const data = "Hello  world";
  const words: WordBox[] = [
    { start: 0, end: 5, left: 10, top: 0, right: 50, bottom: 18 },
    { start: 7, end: 12, left: 60, top: 0, right: 100, bottom: 18 },
  ];
  expect(groupWordsIntoRuns(data, words, 16, SANS).map((r) => r.text)).toEqual(["Hello  world"]);
});

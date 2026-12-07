/**
 * Pure (DOM-free) half of the Word → PDF converter: font substitution rules,
 * text-run grouping, and PDF assembly. The DOM half lives in `docxToPdf.ts`.
 *
 * Kept separate so every rule here is unit-testable in the Node test runner.
 */
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  StandardFonts,
  TextRenderingMode,
  beginText,
  endText,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  type PDFFont,
  type PDFPage,
  type PDFRef,
} from "pdf-lib";

// ---------------------------------------------------------------------------
// Font substitution
// ---------------------------------------------------------------------------

/** Where the metric-compatible substitute fonts are downloaded from. */
export const SUBSTITUTE_FONT_ORIGIN = "https://raw.githubusercontent.com/google/fonts/main";
const G = SUBSTITUTE_FONT_ORIGIN;

/** One face of a substitute font: the TTF to load and its weight/style. */
type Face = { url: string; weight: "normal" | "bold"; style: "normal" | "italic" };

/** Four static faces (regular, bold, italic, bold italic) under one family dir. */
function staticFaces(dir: string, file: string): Face[] {
  return [
    { url: `${G}/${dir}/${file}-Regular.ttf`, weight: "normal", style: "normal" },
    { url: `${G}/${dir}/${file}-Bold.ttf`, weight: "bold", style: "normal" },
    { url: `${G}/${dir}/${file}-Italic.ttf`, weight: "normal", style: "italic" },
    { url: `${G}/${dir}/${file}-BoldItalic.ttf`, weight: "bold", style: "italic" },
  ];
}

/** A variable font (upright + italic files) covering every weight. */
function variableFaces(dir: string, file: string): Face[] {
  return [
    { url: `${G}/${dir}/${file}%5Bwght%5D.ttf`, weight: "normal", style: "normal" },
    { url: `${G}/${dir}/${file}%5Bwght%5D.ttf`, weight: "bold", style: "normal" },
    { url: `${G}/${dir}/${file}-Italic%5Bwght%5D.ttf`, weight: "normal", style: "italic" },
    { url: `${G}/${dir}/${file}-Italic%5Bwght%5D.ttf`, weight: "bold", style: "italic" },
  ];
}

const CARLITO = staticFaces("ofl/carlito", "Carlito");
const CALADEA = staticFaces("ofl/caladea", "Caladea");
const ARIMO = variableFaces("ofl/arimo", "Arimo");
const TINOS = staticFaces("ofl/tinos", "Tinos");
const COUSINE = staticFaces("ofl/cousine", "Cousine");
const GELASIO = variableFaces("ofl/gelasio", "Gelasio");

/**
 * Office fonts most machines don't have, each mapped to an open font with the
 * *same advance widths*. Matching widths is what keeps Word's line breaks —
 * and therefore its page breaks — intact. The real font is still preferred
 * via `local()` when it is installed.
 *
 * Aptos (Word's default since 2023) has no metric-compatible clone; Arimo is
 * the closest-width open sans, so lines may break slightly differently.
 */
export const FONT_SUBSTITUTES: Record<string, Face[]> = {
  Calibri: CARLITO,
  "Calibri Light": CARLITO,
  Cambria: CALADEA,
  Arial: ARIMO,
  Helvetica: ARIMO,
  Aptos: ARIMO,
  "Aptos Display": ARIMO,
  "Times New Roman": TINOS,
  Times: TINOS,
  "Courier New": COUSINE,
  Courier: COUSINE,
  Georgia: GELASIO,
};

/** Family appended to every font stack so an unknown font falls back to a
 * Word-like sans instead of the browser's default serif. */
export const FALLBACK_FAMILY = "DocxFallback";

/**
 * `@font-face` rules aliasing each Office family name to its local install
 * first, then the metric-compatible substitute.
 */
export function fontAliasCss(): string {
  const rules: string[] = [];
  const add = (family: string, localName: string, face: Face) =>
    rules.push(
      `@font-face{font-family:"${family}";font-weight:${face.weight};font-style:${face.style};` +
        `src:local("${localName}"),url("${face.url}") format("truetype");}`,
    );
  for (const [family, faces] of Object.entries(FONT_SUBSTITUTES)) {
    for (const face of faces) add(family, family, face);
  }
  for (const face of ARIMO) add(FALLBACK_FAMILY, "Arial", face);
  return rules.join("\n");
}

const GENERIC_FAMILY = /\b(serif|sans-serif|monospace|cursive|fantasy|system-ui)\s*$/i;

/** Append the fallback family to a CSS font-family value (idempotent). */
export function withFallbackFamily(value: string): string {
  const v = value.trim();
  if (!v || v.includes(FALLBACK_FAMILY) || GENERIC_FAMILY.test(v)) return value;
  return `${v}, ${FALLBACK_FAMILY}`;
}

// ---------------------------------------------------------------------------
// Invisible text layer
// ---------------------------------------------------------------------------

/** Standard-font class used for the invisible text, so the editor's font
 * guessing still sees serif / mono / bold / italic. */
export type TextFace = {
  family: "sans" | "serif" | "mono";
  bold: boolean;
  italic: boolean;
};

const SERIF_HINT =
  /times|cambria|caladea|tinos|georgia|gelasio|garamond|book antiqua|palatino|minion|serif(?!-)|roman|baskerville|constantia/i;
const MONO_HINT = /courier|cousine|consolas|mono|menlo|lucida console/i;

/** Classify a computed CSS font-family/weight/style into a standard face. */
export function classifyFace(fontFamily: string, fontWeight: string, fontStyle: string): TextFace {
  // The first family in the stack is the document's own choice.
  const first = fontFamily.split(",")[0] ?? "";
  const family = MONO_HINT.test(first) ? "mono" : SERIF_HINT.test(first) ? "serif" : "sans";
  const weight = Number.parseInt(fontWeight, 10);
  return {
    family,
    bold: fontWeight === "bold" || (Number.isFinite(weight) && weight >= 600),
    italic: /italic|oblique/.test(fontStyle),
  };
}

/** A word's on-page box, in CSS px relative to the page's top-left corner. */
export type WordBox = {
  /** Index into the source text node's data, for re-slicing the run text. */
  start: number;
  end: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
};

/** One line-run of text ready for the PDF, in CSS px relative to the page. */
export type TextRunBox = {
  text: string;
  left: number;
  top: number;
  width: number;
  height: number;
  /** Font size in CSS px. */
  fontSize: number;
  face: TextFace;
};

/** Hebrew, Arabic, Syriac, Thaana, N'Ko… and their presentation forms. */
const RTL_RANGE = "\\u0590-\\u08ff\\ufb1d-\\ufdff\\ufe70-\\ufefc";
const RTL_CHAR = new RegExp(`[${RTL_RANGE}]`);
const RTL_CHARS = new RegExp(`[${RTL_RANGE}]`, "g");

/**
 * Whether pdf.js will treat extracted text as right-to-left: its bidi step
 * does once at least 30% of the characters are right-to-left (or the text is
 * 4 characters or fewer and has any). It then assumes the PDF stores the text
 * in visual order, as PDFs do, and reorders it to logical order.
 */
export function pdfjsReadsRtl(text: string): boolean {
  const rtl = text.match(RTL_CHARS)?.length ?? 0;
  return rtl > 0 && (rtl / text.length >= 0.3 || text.length <= 4);
}

/**
 * Merge a text node's word boxes into one run per visual line, keeping the
 * original spacing between words (so search finds phrases). A new line
 * starts whenever a word's top moves by more than half the font size.
 *
 * A right-to-left line becomes one run in visual order (words left to right,
 * each right-to-left word reversed), which pdf.js turns back into logical
 * order on extraction.
 */
export function groupWordsIntoRuns(
  data: string,
  words: WordBox[],
  fontSize: number,
  face: TextFace,
): TextRunBox[] {
  const runs: TextRunBox[] = [];
  const emit = (line: WordBox[], text: string) => {
    const left = Math.min(...line.map((w) => w.left));
    const top = Math.min(...line.map((w) => w.top));
    const right = Math.max(...line.map((w) => w.right));
    const bottom = Math.max(...line.map((w) => w.bottom));
    runs.push({
      text,
      left,
      top,
      width: Math.max(right - left, 0),
      height: bottom - top,
      fontSize,
      face,
    });
  };
  const logical = (line: WordBox[]) => data.slice(line[0].start, line[line.length - 1].end);
  const hasRtl = RTL_CHAR.test(data);

  let line: WordBox[] = [];
  const flush = () => {
    if (line.length === 0) return;
    const text = logical(line);
    if (hasRtl && pdfjsReadsRtl(text)) {
      const visual = [...line]
        .sort((a, b) => a.left - b.left)
        .map((w) => {
          const word = data.slice(w.start, w.end);
          return RTL_CHAR.test(word) ? Array.from(word).reverse().join("") : word;
        });
      emit(line, visual.join(" "));
    } else {
      // Left to right: a word further left than the previous one starts a
      // new run (a wrapped line, or bidi-reordered text pdf.js reads as is).
      let start = 0;
      for (let i = 1; i <= line.length; i++) {
        if (i === line.length || line[i].left < line[i - 1].left) {
          emit(line.slice(start, i), logical(line.slice(start, i)));
          start = i;
        }
      }
    }
    line = [];
  };
  for (const w of words) {
    const prev = line[line.length - 1];
    if (prev && Math.abs(w.top - prev.top) > fontSize / 2) flush();
    line.push(w);
  }
  flush();
  return runs;
}

/**
 * A right-to-left line split over several runs (formatting changes, links)
 * comes out of the DOM in logical order, i.e. right to left. Put each such
 * line's runs in left-to-right order so pdf.js joins them into one visual
 * string and reorders the whole line, not each piece on its own.
 */
export function orderRtlLines(runs: TextRunBox[]): TextRunBox[] {
  const out: TextRunBox[] = [];
  let i = 0;
  while (i < runs.length) {
    let j = i + 1;
    const mid = (r: TextRunBox) => r.top + r.height / 2;
    while (j < runs.length && Math.abs(mid(runs[j]) - mid(runs[i])) < runs[i].height / 2) j++;
    const line = runs.slice(i, j);
    const rtl = line.length > 1 && pdfjsReadsRtl(line.map((r) => r.text).join(" "));
    out.push(...(rtl ? line.sort((a, b) => a.left - b.left) : line));
    i = j;
  }
  return out;
}

/** Share of a line box's height below the baseline. Typical Office fonts
 * (win metrics) put ~19–22% of the content area under the baseline. */
const DESCENT_RATIO = 0.21;

/** CSS px → PDF points (CSS px are 1/96", points are 1/72"). */
export const PX_TO_PT = 0.75;

/** A captured page: its JPEG/PNG raster plus the text to overlay. */
export type CapturedPage = {
  /** Page size in CSS px (the Word page size; 1px = 0.75pt). */
  widthPx: number;
  heightPx: number;
  image: { bytes: Uint8Array; type: "jpeg" | "png" };
  runs: TextRunBox[];
};

/** Build the PDF: each page is the raster plus an invisible text layer. */
export async function assembleDocxPdf(pages: CapturedPage[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonts = new Map<string, Promise<PDFFont>>();
  const fontFor = (face: TextFace) => {
    const name = standardFontName(face);
    let font = fonts.get(name);
    if (!font) {
      font = doc.embedFont(name);
      fonts.set(name, font);
    }
    return font;
  };
  const unicode = new GlyphlessFonts(doc);

  for (const p of pages) {
    const w = p.widthPx * PX_TO_PT;
    const h = p.heightPx * PX_TO_PT;
    const page = doc.addPage([w, h]);
    const image =
      p.image.type === "png"
        ? await doc.embedPng(p.image.bytes)
        : await doc.embedJpg(p.image.bytes);
    page.drawImage(image, { x: 0, y: 0, width: w, height: h });
    await drawInvisibleRuns(page, p, fontFor, unicode);
  }
  unicode.finish();
  return doc.save();
}

/** Codes per glyphless font (single-byte). */
const GLYPHLESS_CODES = 256;
/** Glyphless advance in 1/1000 em: a space is narrow (pdf.js reads a wide
 * gap as a word break and splits the run), everything else 1 em. */
export const glyphlessWidth = (ch: string) => (ch === " " ? 250 : 1000);

/**
 * Invisible-text fonts for characters the standard 14 fonts can't encode
 * (Cyrillic, Greek, Arabic, CJK, …): Type 3 fonts whose every glyph is empty
 * (1 em wide; a space ¼ em), with a ToUnicode map giving each code its
 * character. They
 * cost a few hundred bytes, need no font file, and any script becomes
 * searchable, selectable and editable — the raster shows the real glyphs.
 * Codes are handed out per character as they are first seen; a new font
 * starts every 256 characters.
 */
export class GlyphlessFonts {
  private readonly doc: PDFDocument;
  private readonly codes = new Map<string, { font: number; code: number }>();
  private readonly fonts: { ref: PDFRef; chars: string[] }[] = [];

  constructor(doc: PDFDocument) {
    this.doc = doc;
  }

  /** The text as consecutive pieces, each shown in one font. */
  encode(text: string): { ref: PDFRef; hex: string }[] {
    const pieces: { ref: PDFRef; hex: string }[] = [];
    for (const ch of Array.from(text)) {
      let slot = this.codes.get(ch);
      if (!slot) {
        let font = this.fonts[this.fonts.length - 1];
        if (!font || font.chars.length >= GLYPHLESS_CODES) {
          font = { ref: this.doc.context.nextRef(), chars: [] };
          this.fonts.push(font);
        }
        slot = { font: this.fonts.length - 1, code: font.chars.length };
        font.chars.push(ch);
        this.codes.set(ch, slot);
      }
      const ref = this.fonts[slot.font].ref;
      const hex = slot.code.toString(16).padStart(2, "0");
      const last = pieces[pieces.length - 1];
      if (last?.ref === ref) last.hex += hex;
      else pieces.push({ ref, hex });
    }
    return pieces;
  }

  /** Write the fonts (call once, after the last page). */
  finish(): void {
    const ctx = this.doc.context;
    for (const { ref, chars } of this.fonts) {
      // "w 0 d0": a w-unit advance (1000 = 1 em) and nothing painted.
      const glyph = ctx.register(ctx.stream("1000 0 d0"));
      const space = ctx.register(ctx.stream(`${glyphlessWidth(" ")} 0 d0`));
      ctx.assign(
        ref,
        ctx.obj({
          Type: "Font",
          Subtype: "Type3",
          // A real em box: pdf.js sizes its word-gap tests from it.
          FontBBox: [0, -200, 1000, 800],
          FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
          CharProcs: { g: glyph, s: space },
          Encoding: {
            Type: "Encoding",
            Differences: [0, ...chars.map((ch) => PDFName.of(ch === " " ? "s" : "g"))],
          },
          FirstChar: 0,
          LastChar: chars.length - 1,
          Widths: chars.map(glyphlessWidth),
          Resources: {},
          ToUnicode: ctx.register(ctx.stream(toUnicodeCMap(chars))),
        }),
      );
    }
  }
}

/** A ToUnicode CMap mapping single-byte code i to chars[i]. */
export function toUnicodeCMap(chars: string[]): string {
  const utf16 = (ch: string) =>
    Array.from({ length: ch.length }, (_, i) =>
      ch.charCodeAt(i).toString(16).padStart(4, "0"),
    ).join("");
  const blocks: string[] = [];
  for (let i = 0; i < chars.length; i += 100) {
    const slice = chars.slice(i, i + 100);
    blocks.push(
      `${slice.length} beginbfchar\n` +
        slice
          .map((ch, j) => `<${(i + j).toString(16).padStart(2, "0")}> <${utf16(ch)}>`)
          .join("\n") +
        "\nendbfchar",
    );
  }
  return [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def",
    "/CMapType 2 def",
    "1 begincodespacerange",
    "<00> <ff>",
    "endcodespacerange",
    ...blocks,
    "endcmap",
    "CMapName currentdict /CMap defineresource pop",
    "end",
    "end",
  ].join("\n");
}

function standardFontName(face: TextFace): StandardFonts {
  const table: Record<TextFace["family"], StandardFonts[]> = {
    // [regular, bold, italic, bold italic]
    sans: [
      StandardFonts.Helvetica,
      StandardFonts.HelveticaBold,
      StandardFonts.HelveticaOblique,
      StandardFonts.HelveticaBoldOblique,
    ],
    serif: [
      StandardFonts.TimesRoman,
      StandardFonts.TimesRomanBold,
      StandardFonts.TimesRomanItalic,
      StandardFonts.TimesRomanBoldItalic,
    ],
    mono: [
      StandardFonts.Courier,
      StandardFonts.CourierBold,
      StandardFonts.CourierOblique,
      StandardFonts.CourierBoldOblique,
    ],
  };
  return table[face.family][(face.bold ? 1 : 0) + (face.italic ? 2 : 0)];
}

/**
 * Draw each run in render mode 3 (invisible), sized and horizontally scaled
 * so its glyph advances span exactly the on-screen run. pdf.js then extracts
 * it for search, selection, and the editor's click-to-edit text boxes, while
 * the raster underneath stays what the reader sees. A run the matching
 * standard font can encode uses it (its metrics and face carry over to the
 * editor); any other run goes through the glyphless Unicode fonts.
 */
async function drawInvisibleRuns(
  page: PDFPage,
  p: CapturedPage,
  fontFor: (face: TextFace) => Promise<PDFFont>,
  unicode: GlyphlessFonts,
): Promise<void> {
  const h = p.heightPx * PX_TO_PT;
  const keys = new Map<PDFFont | PDFRef, PDFName>();
  const keyFor = (font: PDFFont | PDFRef) => {
    let key = keys.get(font);
    if (!key) {
      key = page.node.newFontDictionary("F", "ref" in font ? font.ref : font);
      keys.set(font, key);
    }
    return key;
  };
  const charsets = new Map<PDFFont, Set<number>>();
  const ops = [beginText(), setTextRenderingMode(TextRenderingMode.Invisible)];
  let count = 0;
  let current: PDFFont | PDFRef | undefined;
  const use = (font: PDFFont | PDFRef) => {
    if (font !== current) ops.push(setFontAndSize(keyFor(font), 1));
    current = font;
  };

  for (const run of p.runs) {
    const text = run.text.replace(/\s/g, " ");
    if (text.trim() === "" || run.width <= 0) continue;
    const size = run.fontSize * PX_TO_PT;
    if (!(size > 0)) continue;
    const baselinePx = run.top + run.height * (1 - DESCENT_RATIO);
    const at = (scaleX: number) =>
      setTextMatrix(size * scaleX, 0, 0, size, run.left * PX_TO_PT, h - baselinePx * PX_TO_PT);

    const font = await fontFor(run.face);
    let charset = charsets.get(font);
    if (!charset) {
      charset = new Set(font.getCharacterSet());
      charsets.set(font, charset);
    }
    const standard = Array.from(text).every((ch) => charset.has(ch.codePointAt(0) ?? -1));
    let shown = false;
    if (standard) {
      try {
        const encoded = font.encodeText(text);
        const natural = font.widthOfTextAtSize(text, size);
        if (natural > 0) {
          use(font);
          ops.push(at(clamp((run.width * PX_TO_PT) / natural, 0.25, 4)), showText(encoded));
          shown = true;
        }
      } catch {
        /* fall through to the Unicode fonts */
      }
    }
    if (!shown) {
      const natural = (Array.from(text).reduce((w, ch) => w + glyphlessWidth(ch), 0) / 1000) * size;
      ops.push(at(clamp((run.width * PX_TO_PT) / natural, 0.05, 4)));
      for (const piece of unicode.encode(text)) {
        use(piece.ref);
        ops.push(showText(PDFHexString.of(piece.hex)));
      }
    }
    count++;
  }
  ops.push(endText());
  if (count > 0) page.pushOperators(...ops);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

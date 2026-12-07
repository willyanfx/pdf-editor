import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { ConversionError } from "./conversionError";

/** Page geometry for generated (text/sheet) PDFs: US Letter with 1" margins. */
const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 72;
const FONT_SIZE = 11;
const LINE_HEIGHT = FONT_SIZE * 1.4;

/** Office MIME types and extensions we can convert client-side. */
export const CONVERTIBLE_ACCEPT =
  ".docx,.xlsx,.xls,.csv,.png,.jpg,.jpeg,.heic,.heif,.html,.htm," +
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document," +
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet," +
  "application/vnd.ms-excel,text/csv,image/png,image/jpeg,image/heic,image/heif,text/html";

function extOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** True for files convertToPdf() can handle (used to route drops/picks). */
export function isConvertible(file: File): boolean {
  const ext = extOf(file.name);
  return [
    "docx",
    "xlsx",
    "xls",
    "csv",
    "png",
    "jpg",
    "jpeg",
    "heic",
    "heif",
    "html",
    "htm",
  ].includes(ext);
}

/**
 * Convert a non-PDF file (image, Word .docx, Excel .xlsx/.csv, HEIC, HTML) into
 * PDF bytes. Throws for unsupported types. Pure client-side; no upload.
 */
export async function convertToPdf(file: File): Promise<Uint8Array> {
  const ext = extOf(file.name);
  if (ext === "png" || ext === "jpg" || ext === "jpeg") return imageToPdf(file);
  if (ext === "heic" || ext === "heif") return heicToPdf(file);
  if (ext === "docx") return docxToPdf(file);
  if (ext === "xlsx" || ext === "xls" || ext === "csv") return spreadsheetToPdf(file);
  if (ext === "html" || ext === "htm") {
    // Lazy import keeps html2canvas-pro out of every non-HTML conversion.
    const { htmlToPdf } = await import("./htmlToPdf");
    return htmlToPdf(file);
  }
  throw new Error(`Unsupported file type: .${ext}`);
}

/** One image → one page sized to fit the image within margins. */
async function imageToPdf(file: File): Promise<Uint8Array> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const doc = await PDFDocument.create();
  const isPng = file.type === "image/png" || extOf(file.name) === "png";
  const image = isPng ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);

  const maxW = PAGE_W - MARGIN;
  const maxH = PAGE_H - MARGIN;
  const ratio = Math.min(maxW / image.width, maxH / image.height, 1);
  const w = image.width * ratio;
  const h = image.height * ratio;

  const page = doc.addPage([PAGE_W, PAGE_H]);
  page.drawImage(image, {
    x: (PAGE_W - w) / 2,
    y: (PAGE_H - h) / 2,
    width: w,
    height: h,
  });
  return doc.save();
}

/**
 * HEIC/HEIF image → one-page PDF.
 * Browsers except Safari cannot decode HEIC natively, so we run the heic-to
 * WASM decoder to produce JPEG bytes first, then embed those via pdf-lib.
 * The library is lazy-imported so its WASM bundle is only loaded on first use.
 */
async function heicToPdf(file: File): Promise<Uint8Array> {
  const { heicTo } = await import("heic-to");
  const jpegBlob = await heicTo({ blob: file, type: "image/jpeg", quality: 0.92 });
  const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());

  const doc = await PDFDocument.create();
  const image = await doc.embedJpg(jpegBytes);

  const maxW = PAGE_W - MARGIN;
  const maxH = PAGE_H - MARGIN;
  const ratio = Math.min(maxW / image.width, maxH / image.height, 1);
  const w = image.width * ratio;
  const h = image.height * ratio;

  const page = doc.addPage([PAGE_W, PAGE_H]);
  page.drawImage(image, {
    x: (PAGE_W - w) / 2,
    y: (PAGE_H - h) / 2,
    width: w,
    height: h,
  });
  return doc.save();
}

/**
 * Word .docx → PDF laid out like Word (see docxToPdf.ts). If the layout path
 * fails (malformed file, no canvas…), fall back to the plain-text conversion
 * so the user still gets their words.
 */
/** First bytes of an OLE compound file: a password-protected .docx (Word
 * wraps it in one) or an old binary .doc renamed to .docx. */
const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

async function docxToPdf(file: File): Promise<Uint8Array> {
  const head = new Uint8Array(await file.slice(0, OLE_MAGIC.length).arrayBuffer());
  if (OLE_MAGIC.every((b, i) => head[i] === b)) {
    throw new ConversionError(
      "This Word file is password-protected or in the old .doc format. Save it from Word as a .docx without a password, then open it here.",
    );
  }
  try {
    const { docxToPdf: layoutDocx } = await import("./docxToPdf");
    return await layoutDocx(file);
  } catch (err) {
    console.warn("Word layout conversion failed; falling back to plain text.", err);
    let bytes: Uint8Array;
    try {
      bytes = await docxToPlainTextPdf(file);
    } catch {
      throw new ConversionError("Couldn't read this Word document. The file may be damaged.");
    }
    const { useToastStore } = await import("../store/useToastStore");
    useToastStore
      .getState()
      .addToast("Couldn't reproduce this document's layout — showing its text only.", "info");
    return bytes;
  }
}

/** Word .docx → text-laid-out PDF (mammoth extracts raw text). */
async function docxToPlainTextPdf(file: File): Promise<Uint8Array> {
  const mammoth = await import("mammoth");
  const arrayBuffer = await file.arrayBuffer();
  const { value } = await mammoth.extractRawText({ arrayBuffer });
  const paragraphs = value.split(/\r?\n/);
  return layoutTextPdf(paragraphs);
}

/** Excel/CSV → a monospaced table-ish text dump, one PDF section per sheet. */
async function spreadsheetToPdf(file: File): Promise<Uint8Array> {
  const XLSX = await import("xlsx");
  const data = new Uint8Array(await file.arrayBuffer());
  const wb = XLSX.read(data, { type: "array" });
  const lines: string[] = [];
  for (const sheetName of wb.SheetNames) {
    lines.push(`# ${sheetName}`);
    const sheet = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, blankrows: false });
    for (const row of rows) {
      // Pad cells into fixed-width columns and join with spaces (WinAnsi standard
      // fonts can't encode tab 0x09), then render with the monospace Courier path.
      lines.push(
        (row ?? [])
          .map((c) =>
            String(c ?? "")
              .padEnd(16)
              .slice(0, 16),
          )
          .join(" "),
      );
    }
    lines.push("");
  }
  return layoutTextPdf(lines, true);
}

/**
 * Strip characters a WinAnsi standard font can't encode: tabs become spaces and
 * any remaining control characters are dropped, so a stray byte in a document
 * never crashes the whole conversion.
 */
function sanitize(s: string): string {
  let out = "";
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === "\t") out += "    ";
    else if (code < 32 || code === 127) continue;
    else out += ch;
  }
  return out;
}

/**
 * Flow an array of paragraph strings onto US-Letter pages with word wrap,
 * creating new pages as needed. `mono` uses Courier (better for tabular data).
 */
async function layoutTextPdf(paragraphs: string[], mono = false): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(mono ? StandardFonts.Courier : StandardFonts.Helvetica);

  let page = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;
  const maxWidth = PAGE_W - MARGIN * 2;

  const newPage = () => {
    page = doc.addPage([PAGE_W, PAGE_H]);
    y = PAGE_H - MARGIN;
  };

  const drawLine = (text: string) => {
    if (y < MARGIN) newPage();
    page.drawText(sanitize(text), {
      x: MARGIN,
      y,
      size: FONT_SIZE,
      font,
      color: rgb(0.1, 0.1, 0.1),
    });
    y -= LINE_HEIGHT;
  };

  for (const para of paragraphs) {
    if (para === "") {
      y -= LINE_HEIGHT; // blank line
      if (y < MARGIN) newPage();
      continue;
    }
    for (const wrapped of wrapText(sanitize(para), font, FONT_SIZE, maxWidth)) {
      drawLine(wrapped);
    }
  }
  return doc.save();
}

/** Greedy word wrap to fit maxWidth at the given font/size. */
function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/(\s+)/)) {
    const candidate = line + word;
    if (font.widthOfTextAtSize(candidate, size) > maxWidth && line.trim() !== "") {
      out.push(line.replace(/\s+$/, ""));
      line = word.replace(/^\s+/, "");
    } else {
      line = candidate;
    }
  }
  if (line.trim() !== "") out.push(line.replace(/\s+$/, ""));
  return out.length ? out : [""];
}

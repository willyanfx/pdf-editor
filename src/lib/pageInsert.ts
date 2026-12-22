import { PDFDocument } from "pdf-lib";
import { ConversionError } from "./conversionError";
import { convertToPdf } from "./convertToPdf";
import { buildPlannedPdf, loadPdf } from "./pageOrganize";
import { planInsert } from "./pageRemap";

/** US Letter, in PDF user units, for generated blank pages. */
const LETTER: [number, number] = [612, 792];
/** A4, in PDF user units. */
const A4: [number, number] = [595.28, 841.89];

/** A source of pages to insert into the open document. */
export type InsertSource =
  | { kind: "pdf"; file: File }
  /** Any convertToPdf-able file: image (one page), Word, Excel, CSV. */
  | { kind: "convert"; file: File }
  | { kind: "blank"; size?: "letter" | "a4"; count?: number };

/**
 * Turn one insert source into a standalone PDFDocument whose pages will be spliced
 * into the open document. Images/Office files route through convertToPdf so they
 * become real pages; blanks are generated; PDFs load directly.
 */
async function sourceToDoc(source: InsertSource): Promise<PDFDocument> {
  if (source.kind === "blank") {
    const doc = await PDFDocument.create();
    const dims = source.size === "a4" ? A4 : LETTER;
    const count = Math.max(1, Math.floor(source.count ?? 1));
    for (let i = 0; i < count; i++) doc.addPage(dims);
    return doc;
  }
  if (source.kind === "convert") {
    const bytes = await convertToPdf(source.file);
    return PDFDocument.load(bytes);
  }
  // kind === "pdf"
  return loadPdf(source.file);
}

/** sourceToDoc, with a failure that names the file: one bad file in a batch
 * stops the batch, so the user has to know which to leave out. */
async function namedSourceToDoc(source: InsertSource): Promise<PDFDocument> {
  try {
    return await sourceToDoc(source);
  } catch (err) {
    if (source.kind === "blank") throw err;
    const name = source.file.name;
    if ((err as { name?: string } | null)?.name === "PdfPasswordError") {
      throw new ConversionError(
        `“${name}” is password-protected. Open it by itself and save an unprotected copy, then add that.`,
      );
    }
    throw new ConversionError(
      err instanceof ConversionError
        ? `“${name}”: ${err.message}`
        : `Couldn’t read “${name}”. The file may be damaged.`,
    );
  }
}

/** Called as each source is done, with how many are. */
export type InsertProgress = (done: number, total: number) => void;

/**
 * Concatenate every insert source into one document, in order: the "extra"
 * document whose pages a page-insert plan (lib/pageRemap.ts planInsert) splices
 * in. `counts` is how many pages each source gave. One source at a time, so a
 * pile of photos is never all decoded in memory at once.
 */
export async function joinSources(
  sources: InsertSource[],
  onProgress?: InsertProgress,
): Promise<{ doc: PDFDocument; counts: number[] }> {
  if (sources.length === 1) {
    const doc = await namedSourceToDoc(sources[0]);
    onProgress?.(1, 1);
    return { doc, counts: [doc.getPageCount()] };
  }
  const doc = await PDFDocument.create();
  const counts: number[] = [];
  for (const source of sources) {
    const part = await namedSourceToDoc(source);
    const copied = await doc.copyPages(part, part.getPageIndices());
    for (const p of copied) doc.addPage(p);
    counts.push(copied.length);
    onProgress?.(counts.length, sources.length);
  }
  return { doc, counts };
}

/** `joinSources` when only the document matters. */
export async function sourcesToDoc(
  sources: InsertSource[],
  onProgress?: InsertProgress,
): Promise<PDFDocument> {
  return (await joinSources(sources, onProgress)).doc;
}

/**
 * Build a new PDF that splices the pages from `sources` into `baseFile` at the
 * given 0-based output position (0 = before the first page; baseCount = after the
 * last). Multiple sources are concatenated in order at that position.
 *
 * Returns the merged bytes plus `insertedCount` (how many pages were added). The
 * base document's pages keep their relative order; only their absolute index
 * shifts by `insertedCount` for pages at or after `position`.
 */
export async function buildInsertedPdf(
  baseFile: File,
  sources: InsertSource[],
  position: number,
): Promise<{ bytes: Uint8Array; insertedCount: number }> {
  const [baseDoc, extra] = await Promise.all([loadPdf(baseFile), sourcesToDoc(sources)]);
  const baseCount = baseDoc.getPageCount();
  const insertedCount = extra.getPageCount();
  const identity = baseDoc.getPageIndices();
  const { layout } = planInsert(baseCount, identity, Math.max(0, position), insertedCount);
  const bytes = await buildPlannedPdf(baseDoc, layout, extra);
  return { bytes, insertedCount };
}

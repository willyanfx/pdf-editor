/**
 * Last-chance repairs for .docx files docx-preview fails to parse. Only used
 * after a parse error, so well-formed documents never go through here.
 */
import JSZip from "jszip";

/** An innermost markup-compatibility block (one holding no other). */
const ALTERNATE_CONTENT =
  /<(\w+):AlternateContent\b[^>]*>((?:(?!<\w+:AlternateContent\b)[\s\S])*?)<\/\1:AlternateContent>/g;

/**
 * Older Mac Word wraps a picture's fill in `mc:AlternateContent` (a Mac-only
 * choice, often a PDF image, plus a PNG fallback). docx-preview's picture
 * parser expects the fill directly and throws. Replace each such block with
 * its fallback (else its first choice); other blocks are left alone.
 */
export function unwrapPictureFills(xml: string): string {
  return xml.replace(ALTERNATE_CONTENT, (block, prefix: string, inner: string) => {
    if (!inner.includes(":blipFill")) return block;
    const pick = (tag: string) =>
      new RegExp(`<${prefix}:${tag}\\b[^>]*>([\\s\\S]*?)</${prefix}:${tag}>`).exec(inner)?.[1];
    return pick("Fallback") ?? pick("Choice") ?? block;
  });
}

/** The document with every repair applied, or null if none changed it. */
export async function repairDocx(file: Blob): Promise<Blob | null> {
  const zip = await JSZip.loadAsync(file);
  let changed = false;
  for (const name of Object.keys(zip.files)) {
    if (!/^word\/[^/]+\.xml$/.test(name)) continue;
    const xml = await zip.file(name)!.async("string");
    const fixed = unwrapPictureFills(xml);
    if (fixed !== xml) {
      zip.file(name, fixed);
      changed = true;
    }
  }
  return changed ? zip.generateAsync({ type: "blob" }) : null;
}

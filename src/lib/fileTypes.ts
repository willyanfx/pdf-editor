import { extOf, isImageFile } from "./imageFile";

// Which files the app can turn into a PDF. Apart from convertToPdf.ts so the UI
// can ask without loading pdf-lib.

/** Office MIME types and extensions we can convert client-side. */
export const CONVERTIBLE_ACCEPT =
  ".docx,.xlsx,.xls,.csv,.png,.jpg,.jpeg,.heic,.heif,.webp,.html,.htm," +
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document," +
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet," +
  "application/vnd.ms-excel,text/csv,image/png,image/jpeg,image/heic,image/heif,image/webp,text/html";

/** Matches on the type too: a page saved or dragged from a browser may have no extension. */
export function isHtmlFile(file: File): boolean {
  return ["html", "htm"].includes(extOf(file.name)) || file.type === "text/html";
}

/** True for files convertToPdf() can handle (used to route drops/picks). */
export function isConvertible(file: File): boolean {
  return (
    ["docx", "xlsx", "xls", "csv"].includes(extOf(file.name)) ||
    isImageFile(file) ||
    isHtmlFile(file)
  );
}

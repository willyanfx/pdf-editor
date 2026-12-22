import { extOf } from "./imageFile";

// Which files the app can turn into a PDF. Apart from convertToPdf.ts so the UI
// can ask without loading pdf-lib.

/** Office MIME types and extensions we can convert client-side. */
export const CONVERTIBLE_ACCEPT =
  ".docx,.xlsx,.xls,.csv,.png,.jpg,.jpeg,.heic,.heif,.webp,.html,.htm," +
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document," +
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet," +
  "application/vnd.ms-excel,text/csv,image/png,image/jpeg,image/heic,image/heif,image/webp,text/html";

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
    "webp",
    "html",
    "htm",
  ].includes(ext);
}

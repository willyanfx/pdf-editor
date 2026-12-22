/**
 * Image files on their way into a PDF. pdf-lib embeds only PNG and JPEG, and
 * embeds JPEG data as is, so a photo's EXIF rotation tag would be lost and a
 * phone picture would come out sideways. Everything that puts an image file in
 * a document goes through `toEmbeddableImage`, which settles both.
 */

export type EmbeddableImage = { bytes: Uint8Array<ArrayBuffer>; type: "image/png" | "image/jpeg" };

const IMAGE_EXTS = ["png", "jpg", "jpeg", "heic", "heif", "webp"];

/** File picker filter for images we can place or turn into pages. */
export const IMAGE_ACCEPT =
  ".png,.jpg,.jpeg,.heic,.heif,.webp,image/png,image/jpeg,image/heic,image/heif,image/webp";

export function extOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** Matches on the extension too: Windows gives .heic files no MIME type. */
export function isImageFile(file: File): boolean {
  return (
    IMAGE_EXTS.includes(extOf(file.name)) ||
    /^image\/(png|jpeg|heic|heif|webp)$/.test(file.type.toLowerCase())
  );
}

function sniff(bytes: Uint8Array): EmbeddableImage["type"] | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

/** The EXIF orientation (1-8) of a JPEG; 1 (upright) when it records none. */
export function jpegOrientation(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 2; // past SOI
  while (pos + 4 <= view.byteLength && view.getUint8(pos) === 0xff) {
    const marker = view.getUint8(pos + 1);
    if (marker === 0xda) break; // image data starts: no EXIF after this
    const length = view.getUint16(pos + 2);
    const body = pos + 4;
    // APP1 holding "Exif\0\0", then a TIFF header.
    if (marker === 0xe1 && body + 14 <= view.byteLength && view.getUint32(body) === 0x45786966) {
      const tiff = body + 6;
      const little = view.getUint16(tiff) === 0x4949;
      const ifd = tiff + view.getUint32(tiff + 4, little);
      if (ifd + 2 > view.byteLength) return 1;
      const entries = view.getUint16(ifd, little);
      for (let i = 0; i < entries; i++) {
        const entry = ifd + 2 + i * 12;
        if (entry + 12 > view.byteLength) return 1;
        if (view.getUint16(entry, little) === 0x0112) {
          const value = view.getUint16(entry + 8, little);
          return value >= 1 && value <= 8 ? value : 1;
        }
      }
      return 1;
    }
    pos += 2 + length;
  }
  return 1;
}

/** Decode with the browser (which applies EXIF rotation) and encode afresh. */
async function reencode(blob: Blob, type: EmbeddableImage["type"]): Promise<EmbeddableImage> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  try {
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No 2D canvas");
    ctx.drawImage(bitmap, 0, 0);
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92));
    if (!out) throw new Error("Could not encode the image");
    return { bytes: new Uint8Array(await out.arrayBuffer()), type };
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0; // free the pixels now, not at GC
  }
}

/** An image file as upright PNG or JPEG bytes. Untouched when it already is. */
export async function toEmbeddableImage(file: File): Promise<EmbeddableImage> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  // By content, not name: phones and chat apps often mislabel images.
  const type = sniff(bytes);
  if (type === "image/png") return { bytes, type };
  if (type === "image/jpeg") {
    return jpegOrientation(bytes) === 1 ? { bytes, type } : reencode(new Blob([bytes]), type);
  }
  if (/^hei[cf]$/.test(extOf(file.name)) || /^image\/hei[cf]$/.test(file.type)) {
    // Only Safari decodes HEIC natively. Lazy, so its WASM loads on first use.
    const { heicTo } = await import("heic-to");
    const jpeg = await heicTo({ blob: file, type: "image/jpeg", quality: 0.92 });
    return { bytes: new Uint8Array(await jpeg.arrayBuffer()), type: "image/jpeg" };
  }
  return reencode(file, "image/png");
}

/** An image file as a data URL that both the browser and the export can draw. */
export async function imageFileToDataUrl(file: File): Promise<string> {
  const { fileToDataUrl } = await import("./file");
  const { bytes, type } = await toEmbeddableImage(file);
  return fileToDataUrl(new File([bytes], file.name, { type }));
}

/** A data URL's picture size in pixels. */
export async function imageSize(dataUrl: string): Promise<{ width: number; height: number }> {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  return { width: img.naturalWidth, height: img.naturalHeight };
}

import { expect, test } from "vite-plus/test";
import { isImageFile, jpegOrientation, toEmbeddableImage } from "./imageFile";

/** The start of a JPEG whose EXIF block records `orientation`. */
function exifJpeg(orientation: number, little: boolean): Uint8Array {
  const tiff = new DataView(new ArrayBuffer(26));
  tiff.setUint16(0, little ? 0x4949 : 0x4d4d);
  tiff.setUint16(2, 42, little);
  tiff.setUint32(4, 8, little); // first IFD
  tiff.setUint16(8, 1, little); // one entry
  tiff.setUint16(10, 0x0112, little);
  tiff.setUint16(12, 3, little); // SHORT
  tiff.setUint32(14, 1, little);
  tiff.setUint16(18, orientation, little);
  const app0 = [0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]; // a segment to skip over
  const app1 = [0xff, 0xe1, 0x00, 2 + 6 + 26, 0x45, 0x78, 0x69, 0x66, 0, 0];
  const pixels = [0xff, 0xda, 0x00, 0x02];
  return Uint8Array.from(
    [0xff, 0xd8].concat(app0, app1, Array.from(new Uint8Array(tiff.buffer)), pixels),
  );
}

test("jpegOrientation reads the EXIF tag in either byte order", () => {
  expect(jpegOrientation(exifJpeg(6, true))).toBe(6);
  expect(jpegOrientation(exifJpeg(8, false))).toBe(8);
});

test("jpegOrientation is 1 without EXIF, for a bad value and for cut-off data", () => {
  expect(jpegOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBe(1);
  expect(jpegOrientation(exifJpeg(99, true))).toBe(1);
  const whole = exifJpeg(6, true);
  for (let n = 2; n < whole.length; n++) {
    expect([1, 6]).toContain(jpegOrientation(whole.slice(0, n)));
  }
});

test("toEmbeddableImage goes by content, not name, and leaves upright images alone", async () => {
  const bytes = new Uint8Array(exifJpeg(1, true));
  const image = await toEmbeddableImage(new File([bytes], "photo.png", { type: "image/png" }));
  expect(image.type).toBe("image/jpeg");
  expect(image.bytes).toEqual(bytes);
});

test("isImageFile accepts images by extension or type", () => {
  expect(isImageFile(new File([], "a.HEIC"))).toBe(true);
  expect(isImageFile(new File([], "a.webp"))).toBe(true);
  expect(isImageFile(new File([], "clipboard", { type: "image/png" }))).toBe(true);
  expect(isImageFile(new File([], "a.pdf", { type: "application/pdf" }))).toBe(false);
});

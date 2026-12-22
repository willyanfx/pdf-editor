import type { PDFPage } from "pdf-lib";
import { normalizeQuarterTurn } from "./pageStampsModel";
import { VIEWER_WIDTH } from "./pdfGeometry";

/*
 * A page has a box in PDF user space and may carry a /Rotate that turns it for
 * display. The viewer shows it after that turn, 800px wide, and page operations
 * (crop, resize) are stored as seen there. These helpers go between the two.
 */

export type Box = { x: number; y: number; width: number; height: number };
export type Insets = { top: number; right: number; bottom: number; left: number };

/** The part of the page a viewer shows: its crop box, within its media box. */
export function visibleBox(page: PDFPage): Box {
  const media = page.getMediaBox();
  const crop = page.getCropBox();
  const x = Math.max(media.x, crop.x);
  const y = Math.max(media.y, crop.y);
  const width = Math.min(media.x + media.width, crop.x + crop.width) - x;
  const height = Math.min(media.y + media.height, crop.y + crop.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : media;
}

/** `box` as seen once turned: its sides swapped on a quarter turn. */
export function turnedSize(
  box: { width: number; height: number },
  rotation: number,
): { width: number; height: number } {
  return normalizeQuarterTurn(rotation) % 180 === 0
    ? { width: box.width, height: box.height }
    : { width: box.height, height: box.width };
}

type Point = { x: number; y: number };
/** a b c d e f, as in a PDF `cm`: a turn by quarters and a move, never a scale. */
export type PageMatrix = [number, number, number, number, number, number];

/** A page as it is seen: upright, its size in points, and the way from there
 * (origin bottom left, y up) into user space; null when they are the same. */
export type ViewFrame = { width: number; height: number; matrix: PageMatrix | null };

/** How the viewer shows `page`: its visible box, after its own /Rotate. */
export function viewFrame(page: PDFPage): ViewFrame {
  const box = visibleBox(page);
  const rotation = normalizeQuarterTurn(page.getRotation().angle);
  const size = turnedSize(box, rotation);
  if (rotation === 0 && box.x === 0 && box.y === 0) return { ...size, matrix: null };
  const right = box.x + box.width;
  const top = box.y + box.height;
  // /Rotate turns the page clockwise, so going back is counter-clockwise, about
  // the corner that ends up at the bottom left.
  const matrix = {
    0: [1, 0, 0, 1, box.x, box.y],
    90: [0, 1, -1, 0, right, box.y],
    180: [-1, 0, 0, -1, right, top],
    270: [0, -1, 1, 0, box.x, top],
  }[rotation] as PageMatrix;
  return { ...size, matrix };
}

/** A point of the page as seen (y up) in user space. */
export function toUserSpace({ matrix }: Pick<ViewFrame, "matrix">, { x, y }: Point): Point {
  if (!matrix) return { x, y };
  const [a, b, c, d, e, f] = matrix;
  return { x: a * x + c * y + e, y: b * x + d * y + f };
}

/** The reverse of toUserSpace. */
export function fromUserSpace({ matrix }: Pick<ViewFrame, "matrix">, { x, y }: Point): Point {
  if (!matrix) return { x, y };
  const [a, b, c, d, e, f] = matrix;
  return { x: a * (x - e) + b * (y - f), y: c * (x - e) + d * (y - f) };
}

/** What is left of `box` after a crop made in the viewer, where the page is
 * shown turned by its own `rotation` and 800px wide. */
export function cropToUserSpace(crop: Insets, box: Box, rotation: number): Box {
  const scale = turnedSize(box, rotation).width / VIEWER_WIDTH;
  // Which side as seen is the user-space left, bottom, right and top.
  const { top, right, bottom, left } = crop;
  const sides = {
    0: [left, bottom, right, top],
    90: [top, left, bottom, right],
    180: [right, top, left, bottom],
    270: [bottom, right, top, left],
  }[normalizeQuarterTurn(rotation)];
  const [l, b, r, t] = sides.map((side) => side * scale);
  return { x: box.x + l, y: box.y + b, width: box.width - l - r, height: box.height - b - t };
}

import { VIEWER_WIDTH, type ScreenRect } from "./pdfGeometry";

/** A point on a page, in 800px screen space, with that page's height. */
export type PagePoint = { pageIndex: number; x: number; y: number; pageHeight: number };

type Size = { width: number; height: number };

/** The longest side a newly placed image gets: half the page's width. */
const MAX_SIDE = VIEWER_WIDTH / 2;
/** How far each further image sits from the one before, so none hides another. */
export const CASCADE = 24;

/** `nth` steps on from `start`, turning back at 0 and at `max` rather than stopping
 * there, where every further image would land on the one before. */
function cascade(start: number, nth: number, max: number): number {
  if (max <= 0) return 0;
  const at = (Math.max(0, Math.min(start, max)) + nth * CASCADE) % (2 * max);
  return at <= max ? at : 2 * max - at;
}

/** The largest size with `source`'s proportions that fits in `box`. */
export function containSize(source: Size, box: Size): Size {
  const scale = Math.min(box.width / source.width, box.height / source.height);
  return { width: source.width * scale, height: source.height * scale };
}

/** Size for a newly placed image: its own proportions, never scaled up. */
export function placedSize(source: Size): Size {
  if (source.width <= MAX_SIDE && source.height <= MAX_SIDE) return { ...source };
  return containSize(source, { width: MAX_SIDE, height: MAX_SIDE });
}

/** Where the `nth` of several images dropped at `point` goes: centred on the
 * point, stepping down-right, and kept on the page. */
export function placeAtPoint(size: Size, point: PagePoint, nth: number): ScreenRect {
  return {
    x: cascade(point.x - size.width / 2, nth, VIEWER_WIDTH - size.width),
    y: cascade(point.y - size.height / 2, nth, point.pageHeight - size.height),
    ...size,
  };
}

/**
 * Convert a pointer position to page coordinates. `rect` is the page shell's
 * on-screen box (already zoomed); `rotation` is the page's preview rotation,
 * which turns the page's contents about the shell's centre.
 */
export function pointOnPage(
  rect: { left: number; top: number; width: number; height: number },
  clientX: number,
  clientY: number,
  rotation: number,
): { x: number; y: number; pageHeight: number } {
  const scale = rect.width / VIEWER_WIDTH;
  const pageHeight = rect.height / scale;
  const dx = (clientX - rect.left) / scale - VIEWER_WIDTH / 2;
  const dy = (clientY - rect.top) / scale - pageHeight / 2;
  const a = (-rotation * Math.PI) / 180;
  return {
    x: dx * Math.cos(a) - dy * Math.sin(a) + VIEWER_WIDTH / 2,
    y: dx * Math.sin(a) + dy * Math.cos(a) + pageHeight / 2,
    pageHeight,
  };
}

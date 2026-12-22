import type { ScreenRect } from "./pdfGeometry";

/**
 * Resizing a page by its edges, the way an artboard is: the frame moves, what is
 * on the page stays. Everything is in the page's own 800px space, where the page
 * now is (0, 0, page.width, page.height) and the frame may reach outside it.
 */

export type Size = { width: number; height: number };
/** Which sides a handle moves: -1 is left/top, 1 right/bottom, 0 neither. */
export type Handle = { x: -1 | 0 | 1; y: -1 | 0 | 1 };

export const HANDLES: Handle[] = [
  { x: -1, y: -1 },
  { x: 0, y: -1 },
  { x: 1, y: -1 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
];

export type DragOptions = {
  /** The page as it is: edges stick to its edges within `snap`. */
  page: Size;
  snap: number;
  /** The shortest and longest side allowed. */
  min: number;
  max: number;
  /** Keep the frame's shape (Shift). */
  proportional?: boolean;
  /** Move the opposite side as well (Alt). */
  fromCentre?: boolean;
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** `value`, or the closest of `targets` when it is within `snap`. */
function stick(value: number, targets: number[], snap: number): number {
  const near = targets.filter((t) => Math.abs(t - value) <= snap);
  return near.sort((a, b) => Math.abs(a - value) - Math.abs(b - value))[0] ?? value;
}

/** The frame after dragging `handle` by `delta` from where `start` was. */
export function dragHandle(
  start: ScreenRect,
  handle: Handle,
  delta: { x: number; y: number },
  { page, snap, min, max, proportional, fromCentre }: DragOptions,
): ScreenRect {
  const along = (side: -1 | 0 | 1, from: number, length: number, by: number, pageSide: number) => {
    if (side === 0) return length;
    const edge = side < 0 ? from : from + length;
    const moved = stick(edge + by, [0, pageSide], snap) - edge;
    return clamp(length + side * moved * (fromCentre ? 2 : 1), min, max);
  };
  let width = along(handle.x, start.x, start.width, delta.x, page.width);
  let height = along(handle.y, start.y, start.height, delta.y, page.height);
  if (proportional) {
    const byWidth = width / start.width;
    const byHeight = height / start.height;
    // The side that was dragged further decides.
    const wanted = Math.abs(byWidth - 1) >= Math.abs(byHeight - 1) ? byWidth : byHeight;
    const scale = clamp(
      wanted,
      min / Math.min(start.width, start.height),
      max / Math.max(start.width, start.height),
    );
    width = start.width * scale;
    height = start.height * scale;
  }
  // The side opposite the handle holds still; without one, the middle does.
  const place = (side: -1 | 0 | 1, from: number, before: number, after: number) => {
    if (fromCentre || side === 0) return from + (before - after) / 2;
    return side < 0 ? from + before - after : from;
  };
  return {
    x: place(handle.x, start.x, start.width, width),
    y: place(handle.y, start.y, start.height, height),
    width,
    height,
  };
}

/** The frame moved as a whole, its edges sticking to the page's. */
export function moveFrame(
  start: ScreenRect,
  delta: { x: number; y: number },
  page: Size,
  snap: number,
): ScreenRect {
  return {
    ...start,
    x: stick(start.x + delta.x, [0, page.width - start.width], snap),
    y: stick(start.y + delta.y, [0, page.height - start.height], snap),
  };
}

/** The frame given a new size around its middle. */
export function sizeFrame(frame: ScreenRect, { width, height }: Size): ScreenRect {
  return {
    x: frame.x + (frame.width - width) / 2,
    y: frame.y + (frame.height - height) / 2,
    width,
    height,
  };
}

/** The parts of the frame outside the page, which become blank paper. */
export function newPaper(frame: ScreenRect, page: Size): ScreenRect[] {
  const right = frame.x + frame.width;
  const bottom = frame.y + frame.height;
  // Left and right strips run the frame's whole height; top and bottom fill between.
  const innerLeft = clamp(0, frame.x, right);
  const innerRight = clamp(page.width, innerLeft, right);
  const innerTop = clamp(0, frame.y, bottom);
  const innerBottom = clamp(page.height, innerTop, bottom);
  return [
    { x: frame.x, y: frame.y, width: innerLeft - frame.x, height: frame.height },
    { x: innerRight, y: frame.y, width: right - innerRight, height: frame.height },
    { x: innerLeft, y: frame.y, width: innerRight - innerLeft, height: innerTop - frame.y },
    { x: innerLeft, y: innerBottom, width: innerRight - innerLeft, height: bottom - innerBottom },
  ].filter((r) => r.width > 0 && r.height > 0);
}

/** The pointer for a handle on a page turned by `rotation`. */
export function handleCursor({ x, y }: Handle, rotation: number): string {
  const steps = Math.round((Math.atan2(x, -y) * 180) / Math.PI / 45 + rotation / 45);
  return ["ns-resize", "nesw-resize", "ew-resize", "nwse-resize"][((steps % 4) + 4) % 4];
}

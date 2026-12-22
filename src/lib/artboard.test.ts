import { expect, test } from "vite-plus/test";
import { dragHandle, handleCursor, moveFrame, newPaper, sizeFrame } from "./artboard";

const page = { width: 800, height: 1000 };
const whole = { x: 0, y: 0, ...page };
const options = { page, snap: 5, min: 50, max: 5000 };

test("dragging an edge moves that edge only", () => {
  expect(dragHandle(whole, { x: 1, y: 0 }, { x: 100, y: 40 }, options)).toEqual({
    ...whole,
    width: 900,
  });
  expect(dragHandle(whole, { x: -1, y: -1 }, { x: -100, y: 200 }, options)).toEqual({
    x: -100,
    y: 200,
    width: 900,
    height: 800,
  });
});

test("Shift keeps the shape and Alt moves both sides", () => {
  const corner = { x: 1, y: 1 } as const;
  expect(dragHandle(whole, corner, { x: 400, y: 10 }, { ...options, proportional: true })).toEqual({
    ...whole,
    width: 1200,
    height: 1500,
  });
  expect(dragHandle(whole, corner, { x: 100, y: 50 }, { ...options, fromCentre: true })).toEqual({
    x: -100,
    y: -50,
    width: 1000,
    height: 1100,
  });
});

test("edges stick to the page's, and a side can't pass its limits", () => {
  const small = { x: 0, y: 0, width: 700, height: 1000 };
  expect(dragHandle(small, { x: 1, y: 0 }, { x: 97, y: 0 }, options).width).toBe(800);
  // Pulled past the opposite edge, which stays where it is.
  expect(dragHandle(whole, { x: -1, y: 0 }, { x: 2000, y: 0 }, options)).toEqual({
    ...whole,
    x: 750,
    width: 50,
  });
  expect(dragHandle(whole, { x: 0, y: 1 }, { x: 0, y: 9000 }, options).height).toBe(5000);
  expect(moveFrame(whole, { x: 4, y: 60 }, page, 5)).toEqual({ ...whole, y: 60 });
});

test("a typed size is set around the middle", () => {
  expect(sizeFrame(whole, { width: 1000, height: 500 })).toEqual({
    x: -100,
    y: 250,
    width: 1000,
    height: 500,
  });
});

test("new paper is exactly the frame's area outside the page", () => {
  const area = (rects: { width: number; height: number }[]) =>
    rects.reduce((sum, r) => sum + r.width * r.height, 0);
  expect(newPaper(whole, page)).toEqual([]);
  expect(newPaper({ x: 100, y: 100, width: 200, height: 200 }, page)).toEqual([]);
  expect(area(newPaper({ x: -50, y: -20, width: 900, height: 1040 }, page))).toBe(
    900 * 1040 - 800 * 1000,
  );
  expect(area(newPaper({ x: 700, y: 900, width: 200, height: 200 }, page))).toBe(
    200 * 200 - 100 * 100,
  );
  expect(area(newPaper({ x: 900, y: 1100, width: 200, height: 200 }, page))).toBe(200 * 200);
});

test("the pointer over a handle turns with the page", () => {
  expect(handleCursor({ x: 1, y: 0 }, 0)).toBe("ew-resize");
  expect(handleCursor({ x: 1, y: 0 }, 90)).toBe("ns-resize");
  expect(handleCursor({ x: -1, y: -1 }, 0)).toBe("nwse-resize");
  expect(handleCursor({ x: 1, y: -1 }, 0)).toBe("nesw-resize");
  expect(handleCursor({ x: 1, y: -1 }, -90)).toBe("nwse-resize");
});

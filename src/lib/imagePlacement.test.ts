import { expect, test } from "vite-plus/test";
import { CASCADE, containSize, placeAtPoint, placedSize, pointOnPage } from "./imagePlacement";

const point = { pageIndex: 0, x: 400, y: 500, pageHeight: 1000 };

test("placedSize keeps proportions, caps the long side and never enlarges", () => {
  expect(placedSize({ width: 1200, height: 600 })).toEqual({ width: 400, height: 200 });
  expect(placedSize({ width: 600, height: 1200 })).toEqual({ width: 200, height: 400 });
  expect(placedSize({ width: 50, height: 30 })).toEqual({ width: 50, height: 30 });
});

test("containSize fits a square into a wide box without stretching it", () => {
  expect(containSize({ width: 800, height: 800 }, { width: 220, height: 120 })).toEqual({
    width: 120,
    height: 120,
  });
});

test("placeAtPoint centres on the point and steps each further image", () => {
  const size = { width: 100, height: 60 };
  expect(placeAtPoint(size, point, 0)).toEqual({ x: 350, y: 470, ...size });
  expect(placeAtPoint(size, point, 2)).toEqual({
    x: 350 + 2 * CASCADE,
    y: 470 + 2 * CASCADE,
    ...size,
  });
});

test("placeAtPoint keeps images on the page", () => {
  const size = { width: 100, height: 60 };
  expect(placeAtPoint(size, { ...point, x: 5, y: 5 }, 0)).toMatchObject({ x: 0, y: 0 });
  expect(placeAtPoint(size, { ...point, x: 799, y: 999 }, 0)).toMatchObject({ x: 700, y: 940 });
});

test("many images at one point all stay on the page, each in its own spot", () => {
  const size = { width: 400, height: 300 };
  for (const at of [point, { ...point, x: 799, y: 999 }]) {
    const spots = Array.from({ length: 30 }, (_, i) => placeAtPoint(size, at, i));
    expect(new Set(spots.map((s) => `${s.x},${s.y}`)).size).toBe(30);
    for (const s of spots) {
      expect(s.x).toBeGreaterThanOrEqual(0);
      expect(s.x).toBeLessThanOrEqual(400);
      expect(s.y).toBeGreaterThanOrEqual(0);
      expect(s.y).toBeLessThanOrEqual(700);
    }
  }
});

test("pointOnPage undoes zoom and the page's preview rotation", () => {
  const rect = { left: 100, top: 50, width: 400, height: 500 }; // zoom 0.5
  expect(pointOnPage(rect, 150, 100, 0)).toEqual({ x: 100, y: 100, pageHeight: 1000 });
  // Turned upside down, the top-left of the screen is the page's bottom-right.
  const turned = pointOnPage(rect, 150, 100, 180);
  expect(turned.x).toBeCloseTo(700);
  expect(turned.y).toBeCloseTo(900);
});

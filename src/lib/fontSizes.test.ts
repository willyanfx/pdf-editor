import { expect, test } from "vite-plus/test";
import { sizeOptions } from "./fontSizes";

test("the size a text has is always one of the choices, in order", () => {
  const options = sizeOptions(31.37);
  expect(options).toContain(31.37);
  expect(options).toEqual([...options].sort((a, b) => a - b));
  expect(options).toContain(32);
});

test("no two choices read the same", () => {
  for (const size of [12, 11.98, 31.6]) {
    const shown = sizeOptions(size).map(Math.round);
    expect(new Set(shown).size).toBe(shown.length);
  }
});

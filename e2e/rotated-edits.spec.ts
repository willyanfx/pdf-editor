import { expect, test, type Page } from "@playwright/test";
import { VIEWER_PDF } from "./global-setup";

/**
 * Edit boxes on rotated pages: drawn at their stored position on mount and after
 * a re-mount, and dragged and resized along with the pointer.
 */

const EDITOR_STORE = "/pdf-editor/src/store/useEditorStore.ts";
const ROTATIONS = [0, 90, 180, 270];
const ZOOMS = [0.5, 1, 1.5];
const RECT = { x: 300, y: 300, width: 120, height: 60 };

type Box = { x: number; y: number; width: number; height: number };

const editBox = (page: Page) => page.locator('.page-shell[data-page-index="0"] .edit-box');

/** Open the fixture, rotate page 1, then add a rectangle to it. */
async function openRotated(page: Page, rotation: number, zoom: number, rect: Box = RECT) {
  await page.goto("/");
  await page.locator('input[type="file"]').setInputFiles(VIEWER_PDF);
  await expect(page.locator("canvas").first()).toBeVisible({ timeout: 15_000 });
  await page.evaluate(
    async ([storeUrl, turn, level]) => {
      const mod = await import(/* @vite-ignore */ storeUrl as string);
      const store = mod.useEditorStore.getState();
      store.setZoom(level);
      if (turn) store.rotatePages([0], turn);
    },
    [EDITOR_STORE, rotation, zoom],
  );
  if (rotation) {
    // The box has to mount on a page that is already rotated.
    await expect(page.locator('.page-shell[data-page-index="0"] .page-transform')).toHaveAttribute(
      "style",
      new RegExp(`rotate\\(${rotation}deg\\)`),
    );
  }
  await page.evaluate(
    async ([storeUrl, box]) => {
      const mod = await import(/* @vite-ignore */ storeUrl as string);
      mod.useEditorStore
        .getState()
        .addEdit({ id: "rotated-rect", type: "rectangle", pageIndex: 0, ...(box as object) });
    },
    [EDITOR_STORE, rect] as const,
  );
  await expect(editBox(page)).toHaveCount(1);
}

async function stored(page: Page): Promise<Box> {
  return page.evaluate(async (storeUrl) => {
    const mod = await import(/* @vite-ignore */ storeUrl);
    const { x, y, width, height } = mod.useEditorStore.getState().edits[0];
    return { x, y, width, height };
  }, EDITOR_STORE);
}

const rectOf = (page: Page): Promise<Box> =>
  editBox(page).evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return { x, y, width, height };
  });

/** Where a box stored at `box` belongs on screen, worked out from the page alone. */
async function expectedRect(page: Page, box: Box, rotation: number, zoom: number): Promise<Box> {
  const layer = await page
    .locator('.page-shell[data-page-index="0"] .page-transform')
    .evaluate((el: HTMLElement) => {
      const b = el.getBoundingClientRect();
      return {
        cx: b.x + b.width / 2,
        cy: b.y + b.height / 2,
        w: el.offsetWidth,
        h: el.offsetHeight,
      };
    });
  const dx = (box.x + box.width / 2 - layer.w / 2) * zoom;
  const dy = (box.y + box.height / 2 - layer.h / 2) * zoom;
  const [ox, oy] = { 0: [dx, dy], 90: [-dy, dx], 180: [-dx, -dy], 270: [dy, -dx] }[rotation]!;
  const quarter = rotation % 180 !== 0;
  const width = (quarter ? box.height : box.width) * zoom;
  const height = (quarter ? box.width : box.height) * zoom;
  return { x: layer.cx + ox - width / 2, y: layer.cy + oy - height / 2, width, height };
}

function expectClose(actual: Box, expected: Box) {
  for (const key of ["x", "y", "width", "height"] as const) {
    expect(
      Math.abs(actual[key] - expected[key]),
      `${key}: ${actual[key]} vs ${expected[key]}`,
    ).toBeLessThan(1);
  }
}

async function expectDrawnWhereStored(page: Page, rotation: number, zoom: number) {
  expectClose(await rectOf(page), await expectedRect(page, await stored(page), rotation, zoom));
}

/** Scroll the box clear of the app's floating bars, so the pointer reaches it. */
const centreOnScreen = (page: Page) =>
  editBox(page).evaluate((el) => el.scrollIntoView({ block: "center" }));

async function dragBy(page: Page, from: { x: number; y: number }, by: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x / 2, from.y + by.y / 2, { steps: 3 });
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 3 });
}

/** Scroll page 1 far enough away to unmount it, or back again. */
async function jumpTo(page: Page, pageIndex: number) {
  await page.evaluate(
    async ([storeUrl, index]) => {
      const mod = await import(/* @vite-ignore */ storeUrl as string);
      mod.useEditorStore.getState().scrollToPage(index);
    },
    [EDITOR_STORE, pageIndex],
  );
}

for (const rotation of ROTATIONS) {
  for (const zoom of ZOOMS) {
    test(`${rotation}° at ${zoom * 100}%: drawn where stored, and follows a drag`, async ({
      page,
    }) => {
      await openRotated(page, rotation, zoom);
      expect(await stored(page)).toEqual(RECT);
      await expectDrawnWhereStored(page, rotation, zoom);

      await jumpTo(page, 5);
      await expect(editBox(page)).toHaveCount(0);
      await jumpTo(page, 0);
      await expect(editBox(page)).toHaveCount(1);
      await expectDrawnWhereStored(page, rotation, zoom);

      // An uneven movement, so swapped axes or a wrong sign can't cancel out.
      await centreOnScreen(page);
      const before = await rectOf(page);
      const by = { x: 60, y: 25 };
      const grab = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
      await dragBy(page, grab, by);
      const moved = { ...before, x: before.x + by.x, y: before.y + by.y };
      expectClose(await rectOf(page), moved);
      await page.mouse.up();
      expectClose(await rectOf(page), moved);
      expect((await stored(page)).x).not.toBeCloseTo(RECT.x, 0);
      await expectDrawnWhereStored(page, rotation, zoom);
    });
  }

  test(`${rotation}°: resizing moves the grabbed edge with the pointer`, async ({ page }) => {
    await openRotated(page, rotation, 1);
    // The page's own left and right edges, wherever the rotation put them.
    for (const side of ["left", "right"] as const) {
      await centreOnScreen(page);
      const start = await stored(page);
      const at = await edgePoint(page, start, side, rotation);
      // 40px outwards along the page's x axis, as seen on screen.
      const out = side === "right" ? 40 : -40;
      const by = { 0: [out, 0], 90: [0, out], 180: [-out, 0], 270: [0, -out] }[rotation]!;
      await dragBy(page, at, { x: by[0], y: by[1] });
      await page.mouse.up();
      const after = await stored(page);
      expectClose(after, {
        ...start,
        x: side === "left" ? start.x - 40 : start.x,
        width: start.width + 40,
      });
      await expectDrawnWhereStored(page, rotation, 1);
    }
  });

  test(`${rotation}°: dragging and resizing stop at the page's edges`, async ({ page }) => {
    const start = { x: 40, y: 60, width: 120, height: 60 };
    await openRotated(page, rotation, 0.5, start);
    await centreOnScreen(page);
    // Resize the left edge, then drag, both far past the page's left edge.
    const past = { 0: [-150, 0], 90: [0, -150], 180: [150, 0], 270: [0, 150] }[rotation]!;
    const at = await edgePoint(page, start, "left", rotation, 0.5);
    await dragBy(page, at, { x: past[0], y: past[1] });
    await page.mouse.up();
    expectClose(await stored(page), { ...start, x: 0, width: 160 });

    const box = await rectOf(page);
    const grab = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await dragBy(page, grab, { x: past[0], y: past[1] });
    await page.mouse.up();
    expectClose(await stored(page), { ...start, x: 0, width: 160 });
    await expectDrawnWhereStored(page, rotation, 0.5);
  });

  test(`${rotation}°: resizing one way leaves an overhanging box's other size alone`, async ({
    page,
  }) => {
    // Hangs over the page's bottom right corner, as a stamp placed there can.
    const start = { x: 720, y: 1000, width: 120, height: 80 };
    await openRotated(page, rotation, 0.5, start);
    await centreOnScreen(page);
    // Drag the page's top edge 20px outwards on screen, which is 40px on the page.
    const at = await edgePoint(page, start, "top", rotation, 0.5);
    const by = { 0: [0, -20], 90: [20, 0], 180: [0, 20], 270: [-20, 0] }[rotation]!;
    await dragBy(page, at, { x: by[0], y: by[1] });
    await page.mouse.up();
    expectClose(await stored(page), { ...start, y: start.y - 40, height: start.height + 40 });
  });
}

/** The screen position of the middle of one of the box's edges (page axes). */
async function edgePoint(
  page: Page,
  box: Box,
  side: "left" | "right" | "top",
  rotation: number,
  zoom = 1,
): Promise<{ x: number; y: number }> {
  const x = { left: box.x, right: box.x + box.width, top: box.x + box.width / 2 }[side];
  const y = side === "top" ? box.y : box.y + box.height / 2;
  return expectedRect(page, { x, y, width: 0, height: 0 }, rotation, zoom);
}

for (const rotation of ROTATIONS) {
  test(`${rotation}°: a note, a highlight and a text box land where they are drawn`, async ({
    page,
  }) => {
    await page.goto("/");
    await page.locator('input[type="file"]').setInputFiles(VIEWER_PDF);
    await expect(page.locator("canvas").first()).toBeVisible({ timeout: 15_000 });
    const shell = page.locator('.page-shell[data-page-index="0"] .page-transform');
    await page.evaluate(
      async ([storeUrl, turn]) => {
        const mod = await import(/* @vite-ignore */ storeUrl as string);
        const store = mod.useEditorStore.getState();
        store.setZoom(0.75);
        if (turn) store.rotatePages([0], turn);
      },
      [EDITOR_STORE, rotation] as const,
    );
    if (rotation) await expect(shell).toHaveAttribute("style", new RegExp(`${rotation}deg`));
    const at = await shell.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return { x: b.x + b.width / 2 - 120, y: Math.max(b.y, 60) + 180 };
    });

    for (const key of ["h", "t", "c"]) {
      await page.keyboard.press(key);
      if (key === "c") await page.mouse.click(at.x, at.y);
      else {
        await dragBy(page, at, { x: 90, y: 45 });
        await page.mouse.up();
      }
      await expect(editBox(page)).toHaveCount(1);
      const box = await rectOf(page);
      // The corner that was pressed is a corner of the box, whichever way it is turned.
      const near = (value: number, start: number, size: number) =>
        Math.min(Math.abs(value - start), Math.abs(value - start - size));
      expect(near(at.x, box.x, box.width), `${key} x`).toBeLessThan(1.5);
      expect(near(at.y, box.y, box.height), `${key} y`).toBeLessThan(1.5);
      if (key === "c") await expect(page.getByLabel("Comment text")).toBeInViewport({ ratio: 1 });
      await page.evaluate(async (storeUrl) => {
        const mod = await import(/* @vite-ignore */ storeUrl);
        const store = mod.useEditorStore.getState();
        for (const edit of store.edits) store.deleteEdit(edit.id);
        store.setMode("select");
      }, EDITOR_STORE);
      await expect(editBox(page)).toHaveCount(0);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    }
  });
}

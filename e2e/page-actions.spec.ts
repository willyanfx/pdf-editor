import { expect, test, type Page } from "@playwright/test";
import { VIEWER_PDF } from "./global-setup";

/** The Pages tools (rotate, crop, page size, delete) and images dropped on it. */

const EDITOR_STORE = "/pdf-editor/src/store/useEditorStore.ts";
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

type Rect = { x: number; y: number; width: number; height: number };

const shell = (page: Page, index = 0) => page.locator(`.page-shell[data-page-index="${index}"]`);
const bar = (page: Page) => page.getByRole("toolbar", { name: "Pages tools" });
const tool = (page: Page) => page.locator(".page-tool-bar");
const button = (page: Page, name: string) => bar(page).getByRole("button", { name, exact: true });

/** The page as it is on screen, turn included. */
async function shown(page: Page, index = 0): Promise<Rect> {
  return shell(page, index)
    .locator(".page-transform")
    .evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, width, height };
    });
}

function state(page: Page) {
  return page.evaluate(async (url) => {
    const mod = await import(/* @vite-ignore */ url);
    const { pageOps, pageOrder, numPages, edits } = mod.useEditorStore.getState();
    return { pageOps, pageOrder, numPages, edits } as {
      pageOps: { pageIndex: number; rotation: number; crop?: Record<string, number> }[];
      pageOrder: number[];
      numPages: number;
      edits: { type: string; pageIndex: number }[];
    };
  }, EDITOR_STORE);
}

async function openAt(page: Page, zoom: number) {
  // A native pop-up is answered "no" by embedded browsers, so none may be used.
  page.on("dialog", (d) => {
    throw new Error(`Unexpected pop-up: ${d.message()}`);
  });
  await page.goto("/");
  await page.locator('input[type="file"]').setInputFiles(VIEWER_PDF);
  await expect(page.locator("canvas").first()).toBeVisible({ timeout: 15_000 });
  await page.evaluate(
    async ([url, level]) => {
      const mod = await import(/* @vite-ignore */ url as string);
      mod.useEditorStore.getState().setZoom(level);
    },
    [EDITOR_STORE, zoom],
  );
  await page.getByRole("button", { name: "Pages tools" }).click();
  await button(page, "Page list").click(); // it opens with the tools, and takes room
  await expect(bar(page)).toBeVisible();
}

for (const zoom of [0.5, 0.75]) {
  for (const turns of [0, 1, 3]) {
    test(`crop keeps what was dragged over at ${zoom * 100}%, turned ${turns * 90}°`, async ({
      page,
    }) => {
      await openAt(page, zoom);
      for (let i = 0; i < turns; i++) await button(page, "Rotate right").click();
      await expect
        .poll(async () => {
          const r = await shown(page);
          return r.width > r.height;
        })
        .toBe(turns % 2 === 1);
      await button(page, "Crop").click();

      const r = await shown(page);
      const at = (u: number, v: number) => [r.x + r.width * u, r.y + r.height * v] as const;
      await page.mouse.move(...at(0.2, 0.3));
      await page.mouse.down();
      await page.mouse.move(...at(0.5, 0.5));
      await page.mouse.move(...at(0.7, 0.6));
      await page.mouse.up();
      await tool(page).getByRole("button", { name: "Crop" }).click();

      // What stays, as shares of the page on screen, read off its own sides.
      const seen = { left: 0.2, top: 0.3, right: 0.3, bottom: 0.4 };
      const own = {
        0: seen,
        1: { left: seen.top, top: seen.right, right: seen.bottom, bottom: seen.left },
        3: { left: seen.bottom, top: seen.left, right: seen.top, bottom: seen.right },
      }[turns]!;
      const height = (Math.max(r.width, r.height) / Math.min(r.width, r.height)) * 800;
      const { crop } = (await state(page)).pageOps[0];
      expect(Math.abs(crop!.left - own.left * 800)).toBeLessThan(3);
      expect(Math.abs(crop!.right - own.right * 800)).toBeLessThan(3);
      expect(Math.abs(crop!.top - own.top * height)).toBeLessThan(3);
      expect(Math.abs(crop!.bottom - own.bottom * height)).toBeLessThan(3);
      await expect(page.locator(".crop-overlay")).toHaveCount(0);
    });
  }
}

test("Escape leaves the crop as it was, and a crop can be undone from the tools", async ({
  page,
}) => {
  await openAt(page, 0.5);
  await button(page, "Crop").click();
  await expect(tool(page).getByRole("button", { name: "Crop" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.locator(".crop-overlay")).toHaveCount(0);
  expect((await state(page)).pageOps).toEqual([]);

  await button(page, "Rotate left").click();
  await button(page, "Reset page").click();
  expect((await state(page)).pageOps[0]).toMatchObject({ rotation: 0 });
});

test("a turned page covers neither the next page nor the tools", async ({ page }) => {
  await openAt(page, 0.5);
  await button(page, "Rotate right").click();
  await expect.poll(async () => (await shown(page)).width).toBeGreaterThan(450);
  const [turned, next, tools] = [
    await shown(page),
    await shown(page, 1),
    (await bar(page).boundingBox())!,
  ];
  expect(tools.y + tools.height).toBeLessThanOrEqual(turned.y);
  expect(next.y).toBeGreaterThan(turned.y + turned.height);
});

for (const twoPages of [false, true]) {
  test(`the tools change the page in view${twoPages ? ", two at a time" : ""}`, async ({
    page,
  }) => {
    await openAt(page, 0.75);
    if (twoPages) {
      await page.locator(".bottombar-zoom-level").click();
      await page.getByRole("menuitemcheckbox", { name: "Two-page view" }).click();
      await page.keyboard.press("Escape");
    }
    // Only scrolled there: nothing on the page was clicked.
    const at = await shown(page);
    await page.mouse.move(at.x + 50, at.y + 100);
    const read = page.locator(".tool-target");
    await expect(read).toHaveText("Page 1");
    await expect(async () => {
      await page.mouse.wheel(0, 300);
      await expect(read).toHaveText(twoPages ? "Page 3" : "Page 4", { timeout: 250 });
    }).toPass();
    const index = twoPages ? 2 : 3;
    await expect(page.getByLabel("Page number")).toHaveValue(String(index + 1));
    await button(page, "Rotate right").click();
    await expect
      .poll(async () => (await state(page)).pageOps.map((o) => [o.pageIndex, o.rotation]))
      .toEqual([[index, 90]]);
    await expect(read).toHaveText(`Page ${index + 1}`);
    await button(page, "Delete page").click();
    await expect.poll(async () => (await state(page)).pageOrder.includes(index)).toBe(false);
    expect((await state(page)).pageOrder).toHaveLength(5);
  });
}

test("delete removes the page at once, and Undo brings it back", async ({ page }) => {
  await openAt(page, 0.5);
  const { pageOrder } = await state(page);
  await button(page, "Delete page").click();
  await expect(shell(page, 0)).toHaveCount(0);
  await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
  await expect(shell(page, 0)).toBeVisible();
  expect((await state(page)).pageOrder).toEqual(pageOrder);
});

/** The page's size in points as the file has it, with a turn made here. */
async function fileSize(page: Page) {
  return page.evaluate(async (url) => {
    const mod = await import(/* @vite-ignore */ url);
    const { loadPdf } = await import(
      /* @vite-ignore */ "/pdf-editor/src/lib/pageOrganize.ts" as string
    );
    const { width, height } = (await loadPdf(mod.useEditorStore.getState().file))
      .getPage(0)
      .getSize();
    return [Math.round(width), Math.round(height)];
  }, EDITOR_STORE);
}

for (const turns of [0, 1]) {
  test(`dragging a page's edge resizes it, turned ${turns * 90}°`, async ({ page }) => {
    await openAt(page, 1);
    for (let i = 0; i < turns; i++) await button(page, "Rotate right").click();
    const [w, h] = await fileSize(page);
    const next = await shown(page, 1);
    await button(page, "Resize").click();
    await expect(tool(page)).toBeVisible();
    // The whole page is shown, clear of the tool's bar.
    const handles = page.locator(".artboard-handle");
    await expect
      .poll(async () => {
        const boxes = await handles.evaluateAll((all) =>
          all.map((el) => el.getBoundingClientRect().bottom),
        );
        return Math.max(...boxes) < (await tool(page).boundingBox())!.y;
      })
      .toBe(true);
    await page.waitForTimeout(200);

    // Pull what is the right edge on screen outwards by a tenth of the page.
    const r = await shown(page);
    const right = page.locator(turns ? '[data-handle="0,-1"]' : '[data-handle="1,0"]');
    const at = (await right.boundingBox())!;
    const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
    expect(Math.abs(x - (r.x + r.width))).toBeLessThan(2);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + r.width * 0.05, y + 30);
    await page.mouse.move(x + r.width * 0.1, y + 30);
    await page.mouse.up();
    const width = Number(await tool(page).getByLabel("Width").inputValue());
    expect(Math.abs(width - ((turns ? h : w) * 1.1) / 72)).toBeLessThan(0.05);

    await tool(page).getByRole("button", { name: "Resize", exact: true }).click();
    await expect(tool(page)).toHaveCount(0);
    const [w2, h2] = await fileSize(page);
    expect(Math.abs((turns ? h2 : w2) - (turns ? h : w) * 1.1)).toBeLessThan(4);
    expect(turns ? w2 : h2).toBe(turns ? w : h);
    // The zoom is back, and the other pages are as they were.
    await expect.poll(async () => (await shown(page, 1)).width).toBe(next.width);

    await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
    expect(await fileSize(page)).toEqual([w, h]);
  });
}

test("resizing in a short window keeps the zoom that is saved", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 520 });
  await openAt(page, 1);
  await button(page, "Resize").click();
  await expect(tool(page)).toBeVisible();
  await expect.poll(async () => (await shown(page)).width).toBeLessThan(400);
  const saved = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem("pdf-editor:settings")!).state.zoom);
  expect(await saved()).toBe(1);
  await expect(page.getByRole("button", { name: "Zoom out" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await shown(page)).width).toBe(800);
  expect(await saved()).toBe(1);
});

test("a page's size can be typed or picked, and Escape leaves it alone", async ({ page }) => {
  await openAt(page, 0.5);
  const before = await fileSize(page);
  await button(page, "Resize").click();
  const resize = tool(page).getByRole("button", { name: "Resize", exact: true });
  await expect(resize).toBeDisabled();
  await tool(page).getByLabel("Unit").selectOption("in");
  await tool(page).getByLabel("Width").fill("0.1");
  await expect(resize).toBeDisabled();
  await tool(page).getByLabel("Width").fill("10");
  await expect(resize).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(tool(page)).toHaveCount(0);
  expect(await fileSize(page)).toEqual(before);

  await button(page, "Resize").click();
  await tool(page).getByLabel("Standard size").selectOption("tabloid");
  await resize.click();
  await expect(tool(page)).toHaveCount(0);
  expect(await fileSize(page)).toEqual([792, 1224]);
});

test("the page size tool survives scrolling and leaves other fields their keys", async ({
  page,
}) => {
  await openAt(page, 0.5);
  await button(page, "Resize").click();
  await tool(page).getByLabel("Standard size").selectOption("tabloid");
  const typed = await tool(page).getByLabel("Width").inputValue();

  // Enter in the page box goes to that page; it does not resize this one.
  const pageBox = page.locator(".bottombar-pages input");
  await pageBox.fill("6");
  await pageBox.press("Enter");
  await expect(shell(page, 5)).toBeVisible();
  await expect(tool(page).getByLabel("Width")).toHaveValue(typed);

  // The command palette closes on Escape and the tool stays.
  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.locator(".palette");
  await expect(palette).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
  await expect(tool(page)).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(tool(page)).toHaveCount(0);
  await expect(shell(page, 0)).toBeVisible();
});

test("undo and closing the file leave no page tool behind", async ({ page }) => {
  await openAt(page, 0.5);
  await button(page, "Resize").click();
  await tool(page).getByLabel("Standard size").selectOption("tabloid");
  await tool(page).getByRole("button", { name: "Resize", exact: true }).click();
  await expect(tool(page)).toHaveCount(0);
  await expect(button(page, "Resize")).toBeEnabled();
  await button(page, "Resize").click();
  await expect(tool(page)).toBeVisible();
  // Undo brings the old file back, so the tool's page is gone.
  await page.getByRole("button", { name: /^Undo/ }).first().click();
  await expect(tool(page)).toHaveCount(0);
  await expect(button(page, "Resize")).toBeEnabled();
});

test("the contents can be scaled to a new size from More options", async ({ page }) => {
  await openAt(page, 0.5);
  const next = await shown(page, 1);
  await button(page, "Resize").click();
  await tool(page).getByRole("button", { name: "More options…" }).click();
  const dialog = page.getByRole("dialog", { name: "Page size" });
  await dialog.getByRole("combobox", { name: "New size" }).selectOption("custom");
  await dialog.getByLabel("Unit").selectOption("in");
  await dialog.getByLabel("Width").fill("10");
  await dialog.getByLabel("Height").fill("0.1");
  await expect(dialog.getByRole("button", { name: "Change size" })).toBeDisabled();
  await dialog.getByLabel("Height").fill("5");
  await dialog.getByRole("button", { name: "Change size" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => Math.round((await shown(page)).height)).toBe(200);
  expect(Math.round((await shown(page, 1)).height)).toBe(Math.round(next.height));
});

/** Drop a picture on the middle of the first page. */
async function dropImage(page: Page) {
  const r = await shown(page);
  await page.evaluate(
    ([png, x, y]) => {
      const bytes = Uint8Array.from(atob(png as string), (c) => c.charCodeAt(0));
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([bytes], "photo.png", { type: "image/png" }));
      const at = { clientX: x as number, clientY: y as number };
      const target = document.elementFromPoint(at.clientX, at.clientY)!;
      for (const type of ["dragenter", "dragover", "drop"]) {
        target.dispatchEvent(
          new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, ...at }),
        );
      }
    },
    [PNG, r.x + r.width / 2, r.y + 150] as const,
  );
}

test("a dropped image can go on the page or become the next one", async ({ page }) => {
  await openAt(page, 0.5);
  const { numPages } = await state(page);
  await dropImage(page);
  await page.getByRole("button", { name: "Place on page 1" }).click();
  await expect.poll(async () => (await state(page)).edits.length).toBe(1);
  expect((await state(page)).edits[0]).toMatchObject({ type: "image", pageIndex: 0 });

  await dropImage(page);
  await page.getByRole("button", { name: "Add as a page" }).click();
  await expect.poll(async () => (await state(page)).numPages).toBe(numPages + 1);
  await expect(page.locator(".toast", { hasText: "Page added" })).toBeVisible();
  await expect(shell(page, 1)).toBeVisible();
  // The picture placed before is still on page 1.
  expect((await state(page)).edits[0]).toMatchObject({ pageIndex: 0 });
});

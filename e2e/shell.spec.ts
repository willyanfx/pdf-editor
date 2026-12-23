import { expect, test, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { VIEWER_PDF } from "./global-setup";

/** The frame around the page: tool groups, menus, and getting to text quickly. */

const EDITOR_STORE = "/pdf-editor/src/store/useEditorStore.ts";

async function open(page: Page) {
  await page.goto("./");
  await page.locator('input[type="file"]').setInputFiles(VIEWER_PDF);
  await expect(page.locator(".page-shell canvas").first()).toBeVisible({ timeout: 15_000 });
}

const group = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Tool groups" }).getByRole("button", { name });
const editedDot = (page: Page) => page.locator(".tab-strip").getByRole("img", { name: "Edited" });

/** The middle of the first piece of text on page 1, on screen. */
async function firstText(page: Page) {
  await group(page, "Edit tools").click();
  const hit = page.locator('.page-shell[data-page-index="0"] .existing-text-hit').first();
  await expect(hit).toBeVisible();
  const box = (await hit.boundingBox())!;
  await group(page, "Select tools").click();
  await expect(hit).toHaveCount(0);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("each group shows its own tools and picks up its main one", async ({ page }) => {
  await open(page);
  await group(page, "Edit tools").click();
  const tools = page.getByRole("toolbar", { name: "Edit tools" });
  await expect(tools.getByRole("button", { name: "Edit text" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // A key brings its group along, and Esc leaves the group open.
  await page.keyboard.press("h");
  const comment = page.getByRole("toolbar", { name: "Comment tools" });
  await expect(comment.getByRole("button", { name: "Highlight" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("Escape");
  await expect(comment.getByRole("button", { name: "Highlight" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("double-clicking text opens it, and leaving it alone changes nothing", async ({ page }) => {
  await open(page);
  const at = await firstText(page);
  await page.mouse.dblclick(at.x, at.y);
  const editor = page.locator(".edit-box .rich-text-editor");
  await expect(editor).toBeFocused();
  // The size shown is the size the text has.
  const size = await page.evaluate(async (url) => {
    const { useEditorStore } = await import(/* @vite-ignore */ url);
    return Math.round(useEditorStore.getState().edits[0].fontSize);
  }, EDITOR_STORE);
  await expect(page.getByLabel("Font size").locator("option:checked")).toHaveText(String(size));
  await expect(editedDot(page)).toHaveCount(0);

  await page
    .locator(".page-shell")
    .first()
    .click({ position: { x: 5, y: 5 } });
  await expect(editor).toHaveCount(0);
  await expect(editedDot(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();

  await page.mouse.dblclick(at.x, at.y);
  await expect(editor).toBeFocused();
  await page.keyboard.type("X");
  await expect(editedDot(page)).toHaveCount(1);
});

test("highlighting stays on until Esc", async ({ page }) => {
  await open(page);
  await page.keyboard.press("h");
  const box = (await page.locator(".page-shell").first().boundingBox())!;
  for (const y of [200, 260]) {
    await page.mouse.move(box.x + 200, box.y + y);
    await page.mouse.down();
    await page.mouse.move(box.x + 400, box.y + y + 20, { steps: 4 });
    await page.mouse.up();
  }
  await expect(page.locator(".markup-preview.highlight")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(page.locator(".annotate-layer")).toHaveCount(0);
});

test("a blank PDF opens in its own tab, from the start screen and from New", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: /Blank PDF/ }).click();
  await expect(page.locator(".page-shell canvas").first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("button", { name: /Blank PDF/ }).click();
  const tabs = page.getByRole("tablist", { name: "Open documents" }).getByRole("tab");
  await expect(tabs).toHaveText(["Untitled.pdf", "Untitled 2.pdf"]);
  await expect(editedDot(page)).toHaveCount(0);
});

test("every sidebar tab fits, with attachments and layers too", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sidebar" }).click();
  const panel = page.locator(".side-panel");
  const tabs = panel.getByRole("tab");
  await expect(tabs).toHaveCount(5);
  // The panel slides in, so measure again until it has stopped.
  await expect(async () => {
    const right = (await panel.boundingBox())!;
    const last = (await tabs.last().boundingBox())!;
    expect(last.x + last.width).toBeLessThanOrEqual(right.x + right.width);
  }).toPass({ timeout: 3000 });
});

test("the palette finds a command by what people call it", async ({ page }) => {
  await open(page);
  await page.keyboard.press("ControlOrMeta+k");
  await page.locator(".palette-input").fill("delete page");
  await expect(page.getByRole("option", { name: "Delete this page" })).toBeVisible();
  await page.locator(".palette-input").fill("smaller");
  await expect(page.getByRole("option", { name: "Compress PDF…" })).toBeVisible();
});

for (const width of [1280, 900, 640]) {
  test(`nothing in the bars is cut off or overlaps at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    await open(page);
    await page.keyboard.press("h");
    const done = (await page.getByRole("button", { name: /^Done/ }).boundingBox())!;
    expect(done.x + done.width).toBeLessThanOrEqual(width);
    const tools = (await page.locator(".tool-row-tools").boundingBox())!;
    expect(tools.x + tools.width).toBeLessThanOrEqual(done.x);
    const more = (await page
      .getByRole("button", { name: "Save as another format" })
      .boundingBox())!;
    expect(more.x + more.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

for (const width of [1100, 820, 640]) {
  test(`every tool of every group can be reached at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    await open(page);
    const tools = page.locator(".tool-row-tools");
    const [more, earlier] = [
      page.getByRole("button", { name: "Show more tools" }),
      page.getByRole("button", { name: "Show earlier tools" }),
    ];
    for (const name of ["Select", "Edit", "Comment", "Sign", "Pages", "More"]) {
      await group(page, `${name} tools`).click();
      const cut = () => tools.evaluate((el) => el.scrollWidth - el.clientWidth);
      const last = tools.getByRole("button").last();
      if ((await cut()) > 1) {
        // Something shows that there is more, and brings it in.
        await expect(more).toBeVisible();
        for (let i = 0; i < 6 && (await more.count()); i++) {
          await more.click();
          await page.waitForTimeout(350);
        }
        await expect(earlier).toBeVisible();
      }
      await expect(more).toHaveCount(0);
      // The row may still be scrolling.
      await expect(async () => {
        const [row, end] = [(await tools.boundingBox())!, (await last.boundingBox())!];
        expect(end.x + end.width).toBeLessThanOrEqual(row.x + row.width + 1);
      }).toPass({ timeout: 3000 });
      await last.click({ trial: true });
    }
  });
}

test("a scanned PDF suggests reading its text, an empty one does not", async ({ page }) => {
  const scan = await PDFDocument.create();
  const picture = await scan.embedPng(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  );
  scan.addPage([612, 792]).drawImage(picture, { x: 0, y: 0, width: 612, height: 792 });
  await page.goto("./");
  const tip = page.getByText(/looks like a scanned PDF/);
  await page.getByRole("button", { name: /Blank PDF/ }).click();
  await expect(page.locator(".page-shell canvas").first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1500);
  await expect(tip).toHaveCount(0);
  await page.getByRole("button", { name: "New", exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /Open files/ }).click();
  await (
    await chooser
  ).setFiles({
    name: "scan.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await scan.save()),
  });
  await expect(tip).toBeVisible();
});

import { expect, test, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

/** A PDF of `pages` blank pages. */
async function pdf(name: string, pages: number) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([612, 792]);
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
}

/** Drop generated PNGs on the element matching `selector`. */
async function dropImages(page: Page, selector: string, names: string[]) {
  await page.evaluate(
    async ([sel, files]) => {
      const dataTransfer = new DataTransfer();
      for (const name of files) {
        const canvas = document.createElement("canvas");
        canvas.width = 300;
        canvas.height = 200;
        canvas.getContext("2d")!.fillRect(0, 0, 300, 200);
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r));
        dataTransfer.items.add(new File([blob!], name, { type: "image/png" }));
      }
      const target = document.querySelector(sel)!;
      const box = target.getBoundingClientRect();
      for (const type of ["dragenter", "dragover", "drop"]) {
        const at = { clientX: box.left + box.width / 2, clientY: box.top + 200 };
        target.dispatchEvent(
          new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, ...at }),
        );
      }
    },
    [selector, names] as const,
  );
}

async function toggleTwoPage(page: Page) {
  await page.locator(".bottombar-zoom-level").click();
  await page.getByRole("menuitemcheckbox", { name: "Two-page view" }).click();
}

const pageCount = (page: Page) => page.locator(".bottombar");

test("several images dropped on the empty window become one document", async ({ page }) => {
  await page.goto("./");
  await dropImages(page, "main.app", ["a.png", "b.png", "c.png"]);
  await expect(page.getByText("3 files combined")).toBeVisible({ timeout: 20_000 });
  await expect(pageCount(page)).toContainText("of 3");
  await expect(page.locator(".page-thumb")).toHaveCount(3);
});

test("images dropped in the Pages panel are added once, and nothing lands on the page", async ({
  page,
}) => {
  await page.goto("./");
  await page.locator('input[type="file"]').setInputFiles(await pdf("mine.pdf", 1));
  await expect(pageCount(page)).toContainText("of 1");
  await page.getByRole("button", { name: "Sidebar" }).click();
  await dropImages(page, ".insert-gap", ["a.png", "b.png"]);
  await expect(page.getByText("2 pages added")).toBeVisible();
  await expect(pageCount(page)).toContainText("of 3");
  await expect(page.locator(".edit-box")).toHaveCount(0);
});

test("the Combine dialog joins files in the chosen order", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: /Combine files/ }).click();
  const dialog = page.getByRole("dialog", { name: "Combine files" });
  const add = async (file: Awaited<ReturnType<typeof pdf>>) => {
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      dialog.getByRole("button", { name: /Add files/ }).click(),
    ]);
    await chooser.setFiles(file);
  };
  await add(await pdf("first.pdf", 1));
  await expect(dialog.getByRole("button", { name: "Combine files" })).toBeDisabled();
  await add(await pdf("second.pdf", 2));
  await dialog.getByRole("button", { name: "Move second.pdf up" }).click();
  await expect(dialog.locator(".combine-name")).toHaveText(["second.pdf", "first.pdf"]);
  await dialog.getByRole("button", { name: "Combine 2 files" }).click();
  await expect(dialog).toBeHidden();
  await expect(pageCount(page)).toContainText("of 3");
});

test("files dropped beside the Combine list are added to it", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: /Combine files/ }).click();
  const dialog = page.getByRole("dialog", { name: "Combine files" });
  await dropImages(page, ".split-dialog .sig-header", ["a.png"]);
  await dropImages(page, ".palette-backdrop", ["b.png"]);
  await expect(dialog.locator(".combine-name")).toHaveText(["a.png", "b.png"]);
  await expect(page.locator(".page-shell")).toHaveCount(0);
});

test("an automatic fit beside the panel gives the zoom back", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto("./");
  await page.locator('input[type="file"]').setInputFiles(await pdf("mine.pdf", 4));
  await expect(pageCount(page)).toContainText("of 4");
  const shell = page.locator(".page-shell").first();
  const width = async () => Math.round((await shell.boundingBox())!.width);
  const saved = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem("pdf-editor:settings")!).state);
  const panel = page.getByRole("button", { name: "Sidebar" });
  await expect.poll(width).toBe(800);

  await panel.click();
  await expect.poll(width).toBeLessThan(800);
  expect(await saved()).toMatchObject({ zoom: 1, zoomPreset: null });

  // Two pages still don't fit once the panel closes, so they stay fitted.
  await toggleTwoPage(page);
  await panel.click();
  // Zoom is kept in whole percents, which can leave a fitted spread a few px wide.
  const ROUNDING = 8;
  const overflow = () =>
    page.locator(".pdf-wrapper").evaluate((el) => el.scrollWidth - el.clientWidth);
  await expect.poll(overflow).toBeLessThanOrEqual(ROUNDING);
  await expect.poll(width).toBeLessThan(500);

  // Back to one page, with the panel open and then closed.
  await panel.click();
  await toggleTwoPage(page);
  await expect.poll(overflow).toBeLessThanOrEqual(ROUNDING);
  await panel.click();
  await expect.poll(width).toBe(800);
});

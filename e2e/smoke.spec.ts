import { expect, test } from "@playwright/test";
import { FIXTURE_HTML, FIXTURE_PDF } from "./global-setup";

/**
 * Phase 3 smoke test (item 10 spike). Proves the CI harness can: boot the app
 * under cross-origin isolation, open a PDF through the real file input, and
 * render it — the foundation a fuller suite would build on. Intentionally one
 * test; expand only after this is green in CI.
 */
test("opens a PDF and renders its first page", async ({ page }) => {
  await page.goto("/");

  // The app must be cross-origin isolated for the OCR WASM threads — verifying
  // it here is half the point of the spike (it's the trickiest CI bit).
  expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);

  // Empty state.
  await expect(page.getByRole("heading", { name: "Browser PDF Editor" })).toBeVisible();

  // Drive the hidden file input directly (the dropzone button clicks it).
  await page.locator('input[type="file"]').setInputFiles(FIXTURE_PDF);

  // The viewer mounts a canvas per rendered page once the document loads.
  await expect(page.locator("canvas").first()).toBeVisible({ timeout: 15_000 });
});

test("converts an HTML file to PDF and renders it", async ({ page }) => {
  await page.goto("/");

  // The empty-state input routes every file through openFiles(), which
  // detects the .html extension and converts it into a new PDF document.
  await page.locator('input[type="file"]').setInputFiles(FIXTURE_HTML);

  // Conversion succeeded (toast) and the resulting PDF's first page rendered.
  await expect(page.getByText("Converted to PDF")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("canvas").first()).toBeVisible({ timeout: 15_000 });
});

test("compress dialog opens, shows preset tabs, and closes", async ({ page }) => {
  await page.goto("/");
  await page.locator('input[type="file"]').setInputFiles(FIXTURE_PDF);
  await expect(page.locator("canvas").first()).toBeVisible({ timeout: 15_000 });

  await page.getByRole("button", { name: "Save as another format" }).click();
  await page.getByRole("button", { name: "Smaller file…" }).click();

  const dialog = page.getByRole("dialog", { name: "Compress PDF" });
  await expect(dialog).toBeVisible({ timeout: 3_000 });

  for (const preset of ["Lossless", "Screen", "Ebook", "Printer", "Prepress", "Custom"]) {
    await expect(dialog.getByRole("tab", { name: preset })).toBeVisible();
  }

  const hint = await dialog.locator(".split-hint").first().textContent();
  expect(hint).toMatch(/Current size:/);

  await dialog.getByRole("tab", { name: "Screen" }).click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).not.toBeVisible({ timeout: 2_000 });
});

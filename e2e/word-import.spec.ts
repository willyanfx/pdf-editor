import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { BROKEN_DOCX, WORD_DOCX } from "./global-setup";

/**
 * Word import end to end: open a .docx through the real file input, download
 * the result and read it back with pdf.js — page count, the repeated table
 * header, per-page "Page N of M" fields and the invisible text layer
 * (including Cyrillic) all come from the layout converter.
 */

async function pageTexts(bytes: Uint8Array): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
  const texts: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    texts.push(content.items.map((it) => ("str" in it ? it.str : "")).join(" "));
  }
  return texts;
}

test("a Word document opens with Word's layout and an extractable text layer", async ({ page }) => {
  await page.goto("/");
  await page.locator('input[type="file"]').setInputFiles(WORD_DOCX);
  await expect(page.getByText("Converted to PDF")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("canvas").first()).toBeVisible({ timeout: 15_000 });

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTitle("Download edited PDF").click(),
  ]);
  const texts = await pageTexts(new Uint8Array(await readFile(await download.path())));

  // 80 table rows overflow onto further pages; the page break adds one more.
  expect(texts.length).toBeGreaterThanOrEqual(3);
  const total = texts.length;
  texts.forEach((t, i) => {
    expect(t).toContain("Quarterly report"); // header on every page
    // Fields filled per page (each field is its own run, hence \s+).
    expect(t).toMatch(new RegExp(`Page\\s+${i + 1}\\s+of\\s+${total}\\b`));
  });
  expect(texts[0]).toContain("Regional results");
  expect(texts[0]).toContain("Привет, мир — итоги квартала.");
  // The table's header row repeats on every page it spans.
  const tablePages = texts.slice(0, -1);
  for (const t of tablePages) expect(t).toMatch(/Region\s+Revenue\s+Margin/);
  // No row is lost or duplicated across the splits.
  const rows = texts.join(" ").match(/Region \d+\b/g) ?? [];
  expect(rows).toHaveLength(80);
  expect(new Set(rows).size).toBe(80);
  // The hard page break starts the appendix on its own page.
  expect(texts[total - 1]).toContain("Appendix: methodology");
  expect(texts[total - 1]).not.toContain("Region 80");
});

test("a file that isn't a Word document fails with a message, not a blank editor", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator('input[type="file"]').setInputFiles(BROKEN_DOCX);
  await expect(
    page.getByText("Couldn't read this Word document. The file may be damaged."),
  ).toBeVisible({ timeout: 15_000 });
  // One clear message: no "showing its text only" for text that never came.
  await expect(page.getByText(/showing its text only/)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Browser PDF Editor" })).toBeVisible();
});

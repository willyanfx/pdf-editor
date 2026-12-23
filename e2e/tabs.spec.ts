import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { PDFDict, PDFDocument, PDFHexString, PDFName } from "pdf-lib";
import { FEATURES_PDF, FORM_PDF, VIEWER_PDF } from "./global-setup";

/** Several documents open at once, and the notes and settings that go with them. */

const tab = (page: Page, name: string) => page.locator(".tab-strip").getByRole("tab", { name });

/** Open both fixtures, each in its own tab, and bring viewer.pdf (6 pages) to the front. */
async function openBoth(page: Page) {
  await page.goto("./");
  await page.locator('input[type="file"]').setInputFiles([FEATURES_PDF, VIEWER_PDF]);
  await page.getByRole("alertdialog").getByRole("button", { name: "Separate tabs" }).click();
  await tab(page, "viewer.pdf").click();
  await expect(page.locator(".bottombar")).toContainText("of 6");
  await expect(page.locator(".page-shell canvas").first()).toBeVisible({ timeout: 15_000 });
}

/** Write a note on page 1 with the mouse and keyboard. */
async function writeNote(page: Page, text: string) {
  await page.keyboard.press("c");
  const box = (await page.locator('.page-shell[data-page-index="0"]').boundingBox())!;
  await page.mouse.click(box.x + 200, box.y + 200);
  await expect(page.getByLabel("Comment text")).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Comment text")).toHaveCount(0);
}

test("each tab keeps its own edits and undo history", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openBoth(page);
  await writeNote(page, "In the viewer file");

  await page.keyboard.press("[");
  await expect(page.locator(".bottombar")).toContainText("of 3");
  await expect(page.locator(".edit-box")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Undo/ })).toBeDisabled();

  await page.keyboard.press("]");
  await expect(page.locator(".bottombar")).toContainText("of 6");
  await expect(page.locator(".edit-box")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^Undo/ })).toBeEnabled();
  expect(errors).toEqual([]);
});

test("form answers and bookmarks survive switching tabs", async ({ page }) => {
  await page.goto("./");
  await page.locator('input[type="file"]').setInputFiles([FORM_PDF, FEATURES_PDF]);
  await page.getByRole("alertdialog").getByRole("button", { name: "Separate tabs" }).click();
  await tab(page, "form.pdf").click();
  const name = page.locator(".annotationLayer input[type='text']").first();
  const agree = page.locator(".annotationLayer input[type='checkbox']").first();
  await name.fill("Ada Lovelace");
  await agree.check();
  await agree.blur();
  await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.type("My bookmark");
  await page.keyboard.press("Enter");

  await tab(page, "features.pdf").click();
  await expect(page.locator(".bottombar")).toContainText("of 3");
  await expect(page.getByText("My bookmark")).toHaveCount(0);
  await tab(page, "form.pdf").click();
  await expect(name).toHaveValue("Ada Lovelace");
  await expect(agree).toBeChecked();
  await expect(page.getByText("My bookmark")).toBeVisible();

  const [dl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTitle("Download edited PDF").click(),
  ]);
  const doc = await PDFDocument.load(await readFile(await dl.path()));
  expect(doc.getForm().getTextField("applicant.name").getText()).toBe("Ada Lovelace");
  expect(doc.getForm().getCheckBox("agree").isChecked()).toBe(true);
  const first = doc.catalog
    .lookup(PDFName.of("Outlines"), PDFDict)
    .lookup(PDFName.of("First"), PDFDict);
  expect(first.lookup(PDFName.of("Title"), PDFHexString).decodeText()).toBe("My bookmark");
});

test("closing a changed tab asks first, and an unchanged one just closes", async ({ page }) => {
  await openBoth(page);
  await writeNote(page, "Keep me");
  await page.keyboard.press("Alt+w");
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText("Close “viewer.pdf”?");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator(".edit-box")).toHaveCount(1);

  await tab(page, "features.pdf").click({ button: "middle" });
  await expect(page.locator(".tab-strip").getByRole("tab")).toHaveCount(1);
  await expect(page.locator(".bottombar")).toContainText("of 6");
});

test("unsaved work in every tab comes back after a reload", async ({ page }) => {
  await openBoth(page);
  await writeNote(page, "Second");
  await page.keyboard.press("[");
  await expect(page.locator(".bottombar")).toContainText("of 3");
  await expect(page.locator(".page-shell canvas").first()).toBeVisible();
  await writeNote(page, "First");
  await page.waitForTimeout(2_500); // autosave is debounced

  page.on("dialog", (d) => void d.accept());
  await page.reload();
  await page
    .getByRole("region", { name: "Recover unsaved changes" })
    .getByRole("button", { name: "Recover" })
    .click();
  for (const name of ["features.pdf", "viewer.pdf"]) {
    await tab(page, name).click();
    await expect(page.locator(".edit-box")).toHaveCount(1);
  }
});

test("a download asks once whether to keep notes, and keeps their text", async ({ page }) => {
  await page.goto("./");
  await page.locator('input[type="file"]').setInputFiles(FEATURES_PDF);
  await expect(page.locator(".page-shell canvas").first()).toBeVisible({ timeout: 15_000 });
  await writeNote(page, "Check this clause");

  const save = page.getByTitle("Download edited PDF");
  await save.click();
  const [first] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("alertdialog").getByRole("button", { name: "Keep notes" }).click(),
  ]);
  const doc = await PDFDocument.load(await readFile(await first.path()));
  const note = doc.getPage(0).node.Annots()!.lookup(0, PDFDict);
  expect(note.lookup(PDFName.of("Contents"), PDFHexString).decodeText()).toBe("Check this clause");

  await Promise.all([page.waitForEvent("download"), save.click()]); // no question this time
});

test("Settings lists the shortcuts, and keys typed there don't reach the page", async ({
  page,
}) => {
  await openBoth(page);
  await page.keyboard.press("?");
  const settings = page.getByRole("dialog", { name: "Settings" });
  await expect(settings.getByText("Download the edited PDF")).toBeVisible();
  await settings.getByPlaceholder("Search shortcuts").fill("[");
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
  await expect(tab(page, "viewer.pdf")).toHaveAttribute("aria-selected", "true");
});

async function runCommand(page: Page, name: string) {
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox", { name: "Search commands" }).fill(name);
  await page.getByRole("option", { name }).first().click();
}

test("redaction matches from one document are never offered in another", async ({ page }) => {
  await openBoth(page);
  await runCommand(page, "Search & redact");
  const dialog = page.getByRole("dialog", { name: "Search and redact" });
  await dialog.getByLabel("Text to find").fill("Word");
  await dialog.getByRole("button", { name: "Find" }).click();
  await expect(dialog.locator(".redact-result")).toHaveCount(6);
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await tab(page, "features.pdf").click();
  await expect(page.locator(".bottombar")).toContainText("of 3");
  await runCommand(page, "Search & redact");
  await expect(dialog.locator(".redact-result")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: /^Mark selected/ })).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // Its own document still has them.
  await tab(page, "viewer.pdf").click();
  await runCommand(page, "Search & redact");
  await expect(dialog.locator(".redact-result")).toHaveCount(6);
});

test("a PDF/A export keeps its document on screen until it is done", async ({ page }) => {
  await openBoth(page);
  await runCommand(page, "Export as PDF/A");
  const download = page.waitForEvent("download");
  // Read in the same tick as the click, before the export can finish.
  const reason = await page.evaluate(async () => {
    const url = "/pdf-editor/src/lib/documentHold.ts";
    const { holdReason } = await import(/* @vite-ignore */ url);
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')];
    buttons.find((b) => b.textContent === "Export PDF/A")!.click();
    return holdReason();
  });
  expect(reason).toBe("The PDF is being exported");
  expect((await download).suggestedFilename()).toBe("viewer.pdfa.pdf");
});

import "fake-indexeddb/auto";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import { useChoiceStore } from "../store/useChoiceStore";
import { isDocumentDirty, useEditorStore } from "../store/useEditorStore";
import { useTabsStore } from "../store/useTabsStore";
import { useViewerStore } from "../store/useViewerStore";
import { __testing as autosave, checkForRecovery, flushAutosave } from "./autosave";
import { holdDocument } from "./documentHold";
import {
  __resetTabs,
  closeOtherTabs,
  closeTab,
  hasUnsavedTabs,
  openTab,
  recoverWork,
  stepTab,
  switchTab,
} from "./tabs";

const store = () => useEditorStore.getState();
const tabs = () => useTabsStore.getState().tabs;
const idOf = (name: string) => tabs().find((t) => t.name === name)!.id;
const pdf = (name: string) =>
  new File([new Uint8Array([1, 2, 3])], name, { type: "application/pdf" });
const rect = (id: string) =>
  ({ id, type: "rectangle", pageIndex: 0, x: 1, y: 2, width: 3, height: 4 }) as const;

/** Open a file as the viewer would, with its page count known. */
function open(name: string, pages = 3) {
  openTab(pdf(name));
  store().setNumPages(pages);
}

async function answer(id: string | null) {
  await vi.waitFor(() => expect(useChoiceStore.getState().pending).not.toBeNull());
  useChoiceStore.getState().pending!.resolve(id);
}

const savedNames = async () => {
  await flushAutosave();
  return (await autosave.readRecords()).map((r) => r.fileName).sort();
};

beforeEach(async () => {
  autosave.reset();
  await autosave.clear();
  __resetTabs();
  useEditorStore.setState({ file: null, edits: [], _past: [], _future: [], revision: 0 });
  useViewerStore.setState({ revealPage: null });
});

test("a tab comes back exactly as it was left, undo history included", () => {
  open("a.pdf");
  store().addEdit(rect("a1"));
  store().setPageOrder([2, 0, 1]);
  store().setDocumentPassword("secret");
  store().setSelectedPageIndex(2);
  const before = { ...store() };

  open("b.pdf", 1);
  expect(useViewerStore.getState().revealPage).toBe(0);
  expect(store()).toMatchObject({ edits: [], pageOrder: [0], _past: [], documentPassword: null });
  store().addEdit(rect("b1"));

  switchTab(idOf("a.pdf"));
  expect(store()).toMatchObject({
    file: before.file,
    edits: before.edits,
    pageOrder: [2, 0, 1],
    documentPassword: "secret",
    revision: before.revision,
  });
  expect(useViewerStore.getState().revealPage).toBe(2);
  store().undo();
  store().undo();
  expect(store().edits).toEqual([]);
  store().redo();
  expect(store().edits.map((e) => e.id)).toEqual(["a1"]);

  switchTab(idOf("b.pdf"));
  expect(store().edits.map((e) => e.id)).toEqual(["b1"]);
});

test("zoom and the OCR engine are the app's, not the tab's", () => {
  open("a.pdf");
  store().setZoom(1.5);
  open("b.pdf");
  expect(store().zoom).toBe(1.5);
  store().setZoom(0.8);
  switchTab(idOf("a.pdf"));
  expect(store().zoom).toBe(0.8);
});

test("stepping goes round the tabs both ways", () => {
  for (const name of ["a.pdf", "b.pdf", "c.pdf"]) open(name);
  stepTab(1);
  expect(store().file?.name).toBe("a.pdf");
  stepTab(-1);
  expect(store().file?.name).toBe("c.pdf");
});

test("tabs stay put while work holds the document, and new files wait", () => {
  open("a.pdf");
  open("b.pdf");
  const release = holdDocument("The PDF is being exported");
  switchTab(idOf("a.pdf"));
  expect(store().file?.name).toBe("b.pdf");
  openTab(pdf("c.pdf"));
  expect(store().file?.name).toBe("b.pdf");
  expect(tabs().map((t) => t.name)).toEqual(["a.pdf", "b.pdf", "c.pdf"]);
  release();
  switchTab(idOf("c.pdf"));
  expect(store().file?.name).toBe("c.pdf");
});

test("tabs stay put while text is being extracted", () => {
  open("a.pdf");
  open("b.pdf");
  useEditorStore.setState({ ocrBusy: true });
  switchTab(idOf("a.pdf"));
  expect(store().file?.name).toBe("b.pdf");
  useEditorStore.setState({ ocrBusy: false });
});

test("closing shows the neighbour, and the last one leaves nothing open", async () => {
  for (const name of ["a.pdf", "b.pdf", "c.pdf"]) open(name);
  switchTab(idOf("b.pdf"));
  await closeTab();
  expect(store().file?.name).toBe("c.pdf");
  await closeTab();
  expect(store().file?.name).toBe("a.pdf");
  await closeTab();
  expect(store().file).toBeNull();
  expect(useTabsStore.getState()).toEqual({ tabs: [], activeId: null });
});

test("closing a changed tab asks first, and drops its saved copy", async () => {
  open("a.pdf");
  store().addEdit(rect("a1"));
  open("b.pdf");
  expect(await savedNames()).toEqual(["a.pdf"]);
  expect(isDocumentDirty()).toBe(false);
  expect(hasUnsavedTabs()).toBe(true);

  const kept = closeTab(idOf("a.pdf"));
  await answer(null);
  expect(await kept).toBe(false);
  expect(tabs()).toHaveLength(2);

  const closed = closeOtherTabs();
  await answer("close");
  expect(await closed).toBe(true);
  expect(tabs().map((t) => t.name)).toEqual(["b.pdf"]);
  expect(await savedNames()).toEqual([]);
  expect(hasUnsavedTabs()).toBe(false);
});

test("unsaved work in every tab survives a restart", async () => {
  open("a.pdf");
  store().addEdit(rect("a1"));
  open("b.pdf");
  store().addEdit(rect("b1"));
  expect(await savedNames()).toEqual(["a.pdf", "b.pdf"]);

  // A new session, where another file is opened before the prompt is answered.
  autosave.reset();
  __resetTabs();
  useEditorStore.setState({ file: null, edits: [] });
  await checkForRecovery();
  open("c.pdf");
  recoverWork();

  expect(
    tabs()
      .map((t) => t.name)
      .sort(),
  ).toEqual(["a.pdf", "b.pdf", "c.pdf"]);
  for (const name of ["a", "b"]) {
    if (store().file?.name !== `${name}.pdf`) switchTab(idOf(`${name}.pdf`));
    expect(store().edits.map((e) => e.id)).toEqual([`${name}1`]);
    expect(isDocumentDirty()).toBe(true);
  }
});

import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { useChoiceStore } from "../store/useChoiceStore";
import { useCommentsUiStore } from "../store/useCommentsUiStore";
import { useEditorStore, type PdfEdit } from "../store/useEditorStore";
import { confirmNotesKept, exportCommentsXfdf, stepComment } from "./commentActions";
import { holdReason } from "./documentHold";

const store = () => useEditorStore.getState();
const note = (id: string, pageIndex: number, y: number, text = "") =>
  ({
    id,
    type: "comment",
    pageIndex,
    x: 0,
    y,
    width: 20,
    height: 20,
    text,
    color: "#fff",
  }) as PdfEdit;

beforeEach(() => {
  store().setFile(new File(["x"], "a.pdf"));
  store().setNumPages(3);
  useCommentsUiStore.setState({ exportMode: "flatten", exportModeChosen: false });
});
afterEach(() => useChoiceStore.setState({ pending: null }));

test("stepping follows the visible page order and wraps", () => {
  store().addEdits([note("p0", 0, 5), note("p1-low", 1, 90), note("p1-high", 1, 10)]);
  store().setPageOrder([1, 2, 0]);
  store().selectEdit(null);
  store().setSelectedPageIndex(1);
  const walk = (delta: 1 | -1) => {
    stepComment(delta);
    return store().selectedEditId;
  };
  expect([walk(1), walk(1), walk(1), walk(1)]).toEqual(["p1-high", "p1-low", "p0", "p1-high"]);
  expect(walk(-1)).toBe("p0");
  expect(store().selectedPageIndex).toBe(0);
});

test("with nothing selected, stepping starts from the page being viewed", () => {
  store().addEdits([note("p0", 0, 5), note("p2", 2, 5)]);
  const from = (delta: 1 | -1) => {
    store().selectEdit(null);
    store().setSelectedPageIndex(1);
    stepComment(delta);
    return store().selectedEditId;
  };
  expect(from(1)).toBe("p2");
  expect(from(-1)).toBe("p0");
});

test("a download that would drop written notes asks once and remembers", async () => {
  store().addEdits([note("a", 0, 5, "Check this"), note("b", 0, 9)]);
  const asked = confirmNotesKept();
  await vi.waitFor(() => expect(useChoiceStore.getState().pending).not.toBeNull());
  useChoiceStore.getState().pending!.resolve("native");
  expect(await asked).toBe(true);
  expect(useCommentsUiStore.getState().exportMode).toBe("native");
  expect(await confirmNotesKept()).toBe(true);
});

test("backing out stops the download, and marks without words never ask", async () => {
  store().addEdits([note("b", 0, 9)]);
  expect(await confirmNotesKept()).toBe(true);
  store().updateEdit("b", { text: "Words" });
  const asked = confirmNotesKept();
  await vi.waitFor(() => expect(useChoiceStore.getState().pending).not.toBeNull());
  useChoiceStore.getState().pending!.resolve(null);
  expect(await asked).toBe(false);
  expect(useCommentsUiStore.getState().exportModeChosen).toBe(false);
});

test("tabs can't change while comments are being written to a file", async () => {
  store().addEdits([note("a", 0, 5)]);
  const exporting = exportCommentsXfdf();
  expect(holdReason()).toBe("Comments are being exported");
  await exporting;
  expect(holdReason()).toBeNull();
});

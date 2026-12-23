import { beforeEach, expect, test } from "vite-plus/test";
import {
  captureDocument,
  getDocumentSnapshot,
  isDocumentDirty,
  makeTextEdit,
  textToRuns,
  useEditorStore,
} from "./useEditorStore";

const store = () => useEditorStore.getState();
const lifted = (text = "Hello") =>
  makeTextEdit({
    pageIndex: 0,
    x: 1,
    y: 1,
    width: 50,
    height: 20,
    runs: textToRuns(text),
    origin: "existing",
  });

beforeEach(() => store().setFile(new File(["x"], "a.pdf", { type: "application/pdf" })));

test("opening text and leaving it changes nothing", () => {
  store().liftEdit(lifted());
  expect(store().edits).toHaveLength(1);
  expect(isDocumentDirty(store())).toBe(false);
  store().selectEdit(null);
  expect(store().edits).toHaveLength(0);
  expect(store()._past).toHaveLength(0);
  expect(isDocumentDirty(store())).toBe(false);
});

test("a change to it is one undo step, back to the PDF's own text", () => {
  const edit = lifted();
  store().liftEdit(edit);
  store().updateEdit(edit.id, { runs: textToRuns("Hello!") });
  expect(isDocumentDirty(store())).toBe(true);
  store().selectEdit(null);
  expect(store().edits).toHaveLength(1);
  store().undo();
  expect(store().edits).toHaveLength(0);
  store().redo();
  expect(store().edits).toMatchObject([{ id: edit.id, runs: [{ text: "Hello!" }] }]);
});

test("opening one text after another keeps only the last open", () => {
  store().liftEdit(lifted("one"));
  const two = lifted("two");
  store().liftEdit(two);
  expect(store().edits.map((e) => e.id)).toEqual([two.id]);
});

test("adding something else, or leaving the tab, puts untouched text back", () => {
  store().liftEdit(lifted());
  expect(captureDocument().edits).toHaveLength(0);
  expect(getDocumentSnapshot().edits).toHaveLength(0);
  const added = { ...lifted("new"), origin: "added" as const };
  store().addEdit(added);
  expect(store().edits.map((e) => e.id)).toEqual([added.id]);
  store().undo();
  expect(store().edits).toHaveLength(0);
});

test("deleting untouched text brings the original back without an undo step", () => {
  const edit = lifted();
  store().liftEdit(edit);
  store().deleteEdit(edit.id);
  expect(store().edits).toHaveLength(0);
  expect(store()._past).toHaveLength(0);
});

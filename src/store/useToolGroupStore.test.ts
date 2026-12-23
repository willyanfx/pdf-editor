import { beforeEach, expect, test } from "vite-plus/test";
import { useEditorStore } from "./useEditorStore";
import { useToolGroupStore } from "./useToolGroupStore";

const group = () => useToolGroupStore.getState().group;
const { openGroup } = useToolGroupStore.getState();
const setMode = (mode: Parameters<ReturnType<typeof useEditorStore.getState>["setMode"]>[0]) =>
  useEditorStore.getState().setMode(mode);

beforeEach(() => {
  useEditorStore.getState().setFile(new File(["x"], "a.pdf"));
  openGroup("select");
});

test("a tool picked by its key brings its group along", () => {
  setMode("highlight");
  expect(group()).toBe("comment");
  setMode("redact");
  expect(group()).toBe("edit");
  setMode("hand");
  expect(group()).toBe("select");
});

test("putting a tool down leaves its group open", () => {
  setMode("ink");
  setMode("select");
  expect(group()).toBe("comment");
});

test("opening a group picks up its main tool, or puts the last one down", () => {
  openGroup("edit");
  expect(useEditorStore.getState().mode).toBe("editText");
  openGroup("pages");
  expect(group()).toBe("pages");
  expect(useEditorStore.getState().mode).toBe("select");
});

import { create } from "zustand";
import { useEditorStore, type EditorMode } from "./useEditorStore";

/** The six groups in the rail. The tool row shows the tools of one of them. */
export type ToolGroup = "select" | "edit" | "comment" | "sign" | "pages" | "more";

const GROUP_OF: Partial<Record<EditorMode, ToolGroup>> = {
  hand: "select",
  editText: "edit",
  addText: "edit",
  ocr: "edit",
  redact: "edit",
  signZones: "sign",
};

/** The group a tool belongs to; every tool not listed marks up the page. Null for
 * Select, which any group falls back to when its tool is put down. */
export function groupOfMode(mode: EditorMode): ToolGroup | null {
  return mode === "select" ? null : (GROUP_OF[mode] ?? "comment");
}

type ToolGroupState = {
  group: ToolGroup;
  /** Show a group's tools, starting with its main one. */
  openGroup: (group: ToolGroup) => void;
};

/** Which tools are on show. How the app looks, not part of the document. */
export const useToolGroupStore = create<ToolGroupState>()((set) => ({
  group: "select",
  openGroup: (group) => {
    // The mode first: the subscription below follows it to its own group.
    const { file, setMode } = useEditorStore.getState();
    if (file) setMode(group === "edit" ? "editText" : group === "comment" ? "comment" : "select");
    set({ group });
  },
}));

// A tool picked by key, the command palette or a tab switch brings its group along.
useEditorStore.subscribe((s, prev) => {
  if (s.mode === prev.mode) return;
  const group = groupOfMode(s.mode);
  if (group) useToolGroupStore.setState({ group });
});

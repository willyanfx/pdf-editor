import { create } from "zustand";

/** One open document. For the tab on screen, `name` and `dirty` are as of when
 * it was last put away; the editor store has the live values. */
export type Tab = { id: string; name: string; dirty: boolean };

/** The open tabs, for display. lib/tabs.ts is the only writer: it moves the
 * documents themselves in and out of the editor store. */
export const useTabsStore = create<{ tabs: Tab[]; activeId: string | null }>()(() => ({
  tabs: [],
  activeId: null,
}));

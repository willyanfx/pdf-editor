import { create } from "zustand";
import { persist } from "zustand/middleware";

/** What opening several files at once does. */
export type OpenSeveral = "ask" | "tabs" | "combine";
/** When the tab strip shows: with two or more documents, or always. */
export type TabStripMode = "auto" | "always";

/** App-wide choices made in Settings that no other store owns. */
type Preferences = {
  openSeveral: OpenSeveral;
  tabStrip: TabStripMode;
  setOpenSeveral: (value: OpenSeveral) => void;
  setTabStrip: (value: TabStripMode) => void;
};

export const usePreferencesStore = create<Preferences>()(
  persist(
    (set) => ({
      openSeveral: "ask",
      tabStrip: "auto",
      setOpenSeveral: (openSeveral) => set({ openSeveral }),
      setTabStrip: (tabStrip) => set({ tabStrip }),
    }),
    {
      name: "pdf-editor:preferences",
      partialize: (s) => ({ openSeveral: s.openSeveral, tabStrip: s.tabStrip }),
    },
  ),
);

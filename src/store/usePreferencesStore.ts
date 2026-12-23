import { create } from "zustand";
import { persist } from "zustand/middleware";

/** What opening several files at once does. */
export type OpenSeveral = "ask" | "tabs" | "combine";

/** App-wide choices made in Settings that no other store owns. */
type Preferences = {
  openSeveral: OpenSeveral;
  setOpenSeveral: (value: OpenSeveral) => void;
};

export const usePreferencesStore = create<Preferences>()(
  persist(
    (set) => ({
      openSeveral: "ask",
      setOpenSeveral: (openSeveral) => set({ openSeveral }),
    }),
    {
      name: "pdf-editor:preferences",
      partialize: (s) => ({ openSeveral: s.openSeveral }),
    },
  ),
);

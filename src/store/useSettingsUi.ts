import { create } from "zustand";

export type SettingsPage = "general" | "appearance" | "shortcuts" | "troubleshooting";

/** Which Settings page is showing; null when the dialog is closed. */
type SettingsUi = {
  page: SettingsPage | null;
  open: (page?: SettingsPage) => void;
  close: () => void;
};

export const useSettingsUi = create<SettingsUi>()((set) => ({
  page: null,
  open: (page = "general") => set({ page }),
  close: () => set({ page: null }),
}));

import { create } from "zustand";

export type ExportToolsDialog =
  | "pageImages"
  | "embeddedImages"
  | "sanitize"
  | "printLayout"
  | "accessibility"
  | "pdfa"
  | "combine";

/**
 * Which of the tool dialogs (image export, sanitize, combine…) is open. Pure UI state, kept out
 * of useEditorStore so it is never snapshotted into undo history or autosave.
 */
type ExportToolsUiState = {
  dialog: ExportToolsDialog | null;
  open: (dialog: ExportToolsDialog) => void;
  close: () => void;
};

export const useExportToolsUi = create<ExportToolsUiState>()((set) => ({
  dialog: null,
  open: (dialog) => set({ dialog }),
  close: () => set({ dialog: null }),
}));

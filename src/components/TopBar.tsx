import { FileText, Redo2, Search, Settings, Undo2 } from "lucide-react";
import { useEditorStore } from "../store/useEditorStore";
import { useSettingsUi } from "../store/useSettingsUi";
import { shortcutLabel } from "../lib/shortcuts";
import { DownloadButton, type DownloadState } from "./DownloadButton";
import { NewMenu } from "./NewMenu";
import { TabStrip } from "./TabStrip";

type Props = {
  downloadState: DownloadState;
  onDownload: () => void;
  onOpenPalette: () => void;
};

/** The open documents, and what applies to a document as a whole. The start screen
 * has its own ways to open a file, so there it is only the name and settings. */
export function TopBar({ downloadState, onDownload, onOpenPalette }: Props) {
  const hasFile = useEditorStore((s) => s.file !== null);
  const canUndo = useEditorStore((s) => s._past.length > 0);
  const canRedo = useEditorStore((s) => s._future.length > 0);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);

  return (
    <header className="topbar">
      <span className="topbar-logo" aria-hidden="true">
        <span>
          <FileText size={18} />
        </span>
      </span>
      {hasFile ? (
        <div className="topbar-docs">
          <TabStrip />
          <NewMenu />
        </div>
      ) : (
        <span className="topbar-app-name">PDF Editor</span>
      )}

      <div className="topbar-end">
        {hasFile && (
          <>
            <button
              type="button"
              className="topbar-btn topbar-icon-btn"
              title={`Undo (${shortcutLabel("undo")})`}
              aria-label="Undo"
              disabled={!canUndo}
              onClick={undo}
            >
              <Undo2 size={18} />
            </button>
            <button
              type="button"
              className="topbar-btn topbar-icon-btn"
              title={`Redo (${shortcutLabel("redo")})`}
              aria-label="Redo"
              disabled={!canRedo}
              onClick={redo}
            >
              <Redo2 size={18} />
            </button>
          </>
        )}
        <button
          type="button"
          className="topbar-btn topbar-search"
          aria-label="Search tools and commands"
          title={`Search every tool and command (${shortcutLabel("palette")})`}
          onClick={onOpenPalette}
        >
          <Search size={18} />
          <span>Search tools</span>
        </button>
        <button
          type="button"
          className="topbar-btn topbar-icon-btn"
          title={`Settings and shortcuts (${shortcutLabel("settings")})`}
          aria-label="Settings"
          onClick={() => useSettingsUi.getState().open()}
        >
          <Settings size={18} />
        </button>
        {hasFile && <DownloadButton state={downloadState} onDownload={onDownload} />}
      </div>
    </header>
  );
}

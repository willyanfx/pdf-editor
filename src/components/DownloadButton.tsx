import {
  Archive,
  Check,
  ChevronDown,
  Download,
  FileText,
  ImageDown,
  Loader2,
  Lock,
  MessageSquare,
  MessageSquareDashed,
  Minimize2,
  Table2,
  TextCursorInput,
} from "lucide-react";
import { useEditorStore } from "../store/useEditorStore";
import { useEditorActions } from "../hooks/useEditorActions";
import { isAnnotation } from "../lib/annotations";
import { shortcutLabel } from "../lib/shortcuts";
import { MenuButton, MenuItem } from "./MenuButton";

export type DownloadState = "idle" | "exporting" | "done";

/** The main action, and beside it every other form the document can be saved in. */
export function DownloadButton({
  state,
  onDownload,
}: {
  state: DownloadState;
  onDownload: () => void;
}) {
  const actions = useEditorActions();
  const hasForm = useEditorStore((s) => (s.formFields?.length ?? 0) > 0);
  const hasComments = useEditorStore((s) => s.edits.some(isAnnotation));
  const busy = state === "exporting";

  return (
    <div className="download-split" data-state={state}>
      <button
        type="button"
        className="topbar-btn topbar-download"
        title={`Download edited PDF (${shortcutLabel("download")})`}
        disabled={busy}
        onClick={onDownload}
      >
        {state === "idle" && <Download size={18} />}
        {busy && <Loader2 size={18} className="dl-spin" />}
        {state === "done" && <Check size={18} className="dl-pop" />}
        <span>{state === "idle" ? "Download" : busy ? "Exporting…" : "Saved"}</span>
      </button>
      <MenuButton
        label="Save as"
        buttonLabel="Save as another format"
        title="Smaller file, password, Word, images…"
        className="topbar-btn topbar-download-more"
        chevron={false}
        align="end"
        disabled={busy}
        menu={(close) => {
          const pick = (run: () => unknown) => () => {
            close();
            void run();
          };
          return (
            <>
              <span className="menu-label">PDF</span>
              <MenuItem icon={<Minimize2 />} onClick={pick(actions.openCompressDialog)}>
                Smaller file…
              </MenuItem>
              <MenuItem icon={<Lock />} onClick={pick(actions.openProtectDialog)}>
                With a password…
              </MenuItem>
              <MenuItem icon={<Archive />} onClick={pick(actions.openPdfaExport)}>
                For archiving (PDF/A)…
              </MenuItem>
              {hasForm && (
                <MenuItem icon={<TextCursorInput />} onClick={pick(actions.downloadPdfFlattened)}>
                  With form answers locked in
                </MenuItem>
              )}
              {hasComments && (
                <>
                  <MenuItem
                    icon={<MessageSquare />}
                    onClick={pick(actions.downloadPdfWithComments)}
                  >
                    With notes others can edit
                  </MenuItem>
                  <MenuItem
                    icon={<MessageSquareDashed />}
                    onClick={pick(actions.downloadPdfCommentsFlattened)}
                  >
                    With marks drawn into the page
                  </MenuItem>
                </>
              )}
              <span className="menu-label">Other formats</span>
              <MenuItem icon={<FileText />} onClick={pick(actions.downloadDocx)}>
                Word document
              </MenuItem>
              <MenuItem icon={<ImageDown />} onClick={pick(actions.openExportPageImages)}>
                Pages as images…
              </MenuItem>
              <MenuItem icon={<Table2 />} onClick={pick(actions.downloadCsv)}>
                Text as a spreadsheet (CSV)
              </MenuItem>
            </>
          );
        }}
      >
        <ChevronDown size={16} />
      </MenuButton>
    </div>
  );
}

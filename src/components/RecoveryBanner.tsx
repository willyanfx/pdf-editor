import { RotateCcw } from "lucide-react";
import { useRecoveryStore, discardPending, formatRelativeTime } from "../lib/autosave";
import { recoverWork } from "../lib/tabs";

/** Non-blocking offer to restore last session's unsaved changes. */
export function RecoveryBanner() {
  const info = useRecoveryStore((s) => s.info);
  if (!info) return null;

  return (
    <div className="recovery-banner" role="region" aria-label="Recover unsaved changes">
      <RotateCcw size={16} className="recovery-icon" aria-hidden="true" />
      <span className="recovery-text">
        Recover unsaved changes to <strong>{info.fileName}</strong>
        {info.count > 1 && ` and ${info.count - 1} more`} from {formatRelativeTime(info.savedAt)}?
      </span>
      <button type="button" className="sig-insert recovery-btn" onClick={recoverWork}>
        Recover
      </button>
      <button
        type="button"
        className="sig-cancel recovery-btn"
        onClick={() => void discardPending()}
      >
        Discard
      </button>
    </div>
  );
}

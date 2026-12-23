import { SearchCheck, Trash2 } from "lucide-react";
import { useEditorStore } from "../store/useEditorStore";
import { useEditorActions } from "../hooks/useEditorActions";
import { MenuButton, MenuItem } from "./MenuButton";

/** What goes with the Redact tool beside it: search, preview and the marks made so far. */
export function RedactMenu() {
  const previewSolid = useEditorStore((s) => s.redactPreviewSolid);
  const setPreviewSolid = useEditorStore((s) => s.setRedactPreviewSolid);
  const pending = useEditorStore((s) => s.edits.filter((e) => e.type === "redact").length);
  const { openRedactSearch, clearRedactions } = useEditorActions();

  return (
    <MenuButton
      label="Redaction options"
      buttonLabel="Redaction options"
      title="Find text to redact, preview, remove marks"
      menuClassName="redact-menu"
      menu={(close) => (
        <>
          <MenuItem
            icon={<SearchCheck />}
            onClick={() => {
              close();
              openRedactSearch();
            }}
          >
            Search &amp; redact…
          </MenuItem>
          {pending > 0 && (
            <MenuItem
              icon={<Trash2 />}
              onClick={() => {
                close();
                clearRedactions();
              }}
            >
              Remove all marks
            </MenuItem>
          )}
          <label className="redact-check">
            <input
              type="checkbox"
              checked={previewSolid}
              onChange={(e) => setPreviewSolid(e.target.checked)}
            />
            Show marks as solid black
          </label>
          <p className="menu-note">
            {pending === 0
              ? "No marks yet. What you mark is removed from the file for good when you download."
              : `${pending} mark${pending === 1 ? "" : "s"}. What is under ${pending === 1 ? "it" : "them"} is removed for good when you download.`}
          </p>
        </>
      )}
    >
      {null}
    </MenuButton>
  );
}

import { Combine, FilePlus, FolderOpen, Link2, Plus } from "lucide-react";
import { useEditorActions } from "../hooks/useEditorActions";
import { openBlank } from "../lib/openFiles";
import { shortcutLabel } from "../lib/shortcuts";
import { MenuButton, MenuItem } from "./MenuButton";

/** The button after the tabs: every way to start another document. */
export function NewMenu() {
  const { pickPdf, openCombine, openUrlDialog } = useEditorActions();
  return (
    <MenuButton
      label="New tab"
      title="Open or create a PDF in a new tab"
      className="topbar-btn topbar-new"
      chevron={false}
      menu={(close) => {
        const pick = (run: () => void) => () => {
          close();
          run();
        };
        return (
          <>
            <MenuItem
              icon={<FolderOpen />}
              shortcut={shortcutLabel("open")}
              hint="PDF, Word, Excel, HTML or images"
              onClick={pick(pickPdf)}
            >
              Open files…
            </MenuItem>
            <MenuItem
              icon={<FilePlus />}
              hint="Start with an empty page"
              onClick={pick(() => void openBlank())}
            >
              Blank PDF
            </MenuItem>
            <MenuItem
              icon={<Combine />}
              hint="Join several into one PDF"
              onClick={pick(openCombine)}
            >
              Combine files…
            </MenuItem>
            <MenuItem icon={<Link2 />} hint="Paste a web address" onClick={pick(openUrlDialog)}>
              Open from a link…
            </MenuItem>
          </>
        );
      }}
    >
      <Plus size={18} />
      <span>New</span>
    </MenuButton>
  );
}

import { Fingerprint, Hash, PanelTop } from "lucide-react";
import { useEditorStore } from "../store/useEditorStore";
import { useEditorActions } from "../hooks/useEditorActions";
import { MenuButton, MenuItem } from "./MenuButton";

/** What can be printed at the top and bottom of every page. */
export function StampsMenu() {
  const on = useEditorStore((s) => !!s.pageStamps.headerFooter);
  const { openHeaderFooter } = useEditorActions();
  return (
    <MenuButton
      label="Page numbers"
      title="Page numbers, headers and footers"
      active={on}
      menu={(close) => {
        const pick = (preset?: Parameters<typeof openHeaderFooter>[0]) => () => {
          close();
          openHeaderFooter(preset);
        };
        return (
          <>
            <MenuItem icon={<Hash />} onClick={pick("page-of")}>
              Add page numbers…
            </MenuItem>
            <MenuItem
              icon={<PanelTop />}
              hint={on ? "On. Change or remove it" : "Your own text on every page"}
              onClick={pick()}
            >
              Header &amp; footer…
            </MenuItem>
            <MenuItem
              icon={<Fingerprint />}
              hint="Running numbers for legal files"
              onClick={pick("bates")}
            >
              Bates numbering…
            </MenuItem>
          </>
        );
      }}
    >
      <Hash />
      <span>Page numbers</span>
    </MenuButton>
  );
}

import type { ReactNode } from "react";
import { Ellipsis, Files, MessageSquare, MousePointer2, Pencil, Signature } from "lucide-react";
import { useBookmarksUiStore } from "../store/useBookmarksUiStore";
import { useToolGroupStore, type ToolGroup } from "../store/useToolGroupStore";
import { GROUP_LABEL } from "./toolCatalog";
import { IconTheme } from "./icons";

const GROUPS: { id: ToolGroup; icon: ReactNode; title: string }[] = [
  { id: "select", icon: <MousePointer2 />, title: "Select, move around and find text" },
  { id: "edit", icon: <Pencil />, title: "Change text and images, scan text, redact" },
  { id: "comment", icon: <MessageSquare />, title: "Notes, highlights, drawings and stamps" },
  { id: "sign", icon: <Signature />, title: "Add your signature" },
  { id: "pages", icon: <Files />, title: "Add, turn, crop, number and delete pages" },
  { id: "more", icon: <Ellipsis />, title: "Combine, split, compare, print and check" },
];

/** What the user wants to do. Each group puts its tools in the row above the page. */
export function ToolRail() {
  const group = useToolGroupStore((s) => s.group);
  const openGroup = useToolGroupStore((s) => s.openGroup);

  return (
    <nav className="tool-rail" aria-label="Tool groups">
      <IconTheme size={20}>
        {GROUPS.map(({ id, icon, title }) => (
          <button
            key={id}
            type="button"
            className={group === id ? "rail-btn active" : "rail-btn"}
            aria-label={`${GROUP_LABEL[id]} tools`}
            aria-pressed={group === id}
            title={title}
            onClick={() => {
              openGroup(id);
              if (id === "pages") useBookmarksUiStore.getState().showTab("pages");
            }}
          >
            {icon}
            <span>{GROUP_LABEL[id]}</span>
          </button>
        ))}
      </IconTheme>
    </nav>
  );
}

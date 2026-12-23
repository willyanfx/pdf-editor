import { Shapes, Stamp } from "lucide-react";
import { useEditorStore } from "../store/useEditorStore";
import { useCommentsUiStore } from "../store/useCommentsUiStore";
import { useEditorActions } from "../hooks/useEditorActions";
import { STAMP_PRESETS } from "../lib/annotations";
import { MenuButton } from "./MenuButton";
import { SHAPE_MODES, TOOLS, toolTitle } from "./toolCatalog";

/** Picks which shape to draw. While one is on, the button shows it. */
export function ShapesMenu() {
  const mode = useEditorStore((s) => s.mode);
  const { setMode } = useEditorActions();
  const current = SHAPE_MODES.find((m) => m === mode);
  return (
    <MenuButton
      label="Shapes"
      title="Lines, arrows, boxes and clouds"
      menuClassName="shapes-menu"
      active={!!current}
      menu={(close) => (
        <div className="shapes-grid">
          {SHAPE_MODES.map((m) => (
            <button
              key={m}
              type="button"
              className={"shape-btn" + (mode === m ? " active" : "")}
              aria-pressed={mode === m}
              onClick={() => {
                close();
                setMode(m);
              }}
            >
              {TOOLS[m].icon}
              {TOOLS[m].name}
            </button>
          ))}
        </div>
      )}
    >
      {current ? TOOLS[current].icon : <Shapes />}
      <span>Shapes</span>
    </MenuButton>
  );
}

/** Picks which stamp to place. */
export function StampMenu() {
  const mode = useEditorStore((s) => s.mode);
  const stampId = useCommentsUiStore((s) => s.stampId);
  const setStampId = useCommentsUiStore((s) => s.setStampId);
  const { setMode } = useEditorActions();
  return (
    <MenuButton
      label="Stamps"
      title={toolTitle("stamp")}
      menuClassName="shapes-menu"
      active={mode === "stamp"}
      menu={(close) => (
        <div className="stamp-grid">
          {STAMP_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={"stamp-chip" + (mode === "stamp" && stampId === p.id ? " active" : "")}
              style={{ ["--stamp" as string]: p.color }}
              onClick={() => {
                close();
                setStampId(p.id);
                setMode("stamp");
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}
    >
      <Stamp />
      <span>Stamp</span>
    </MenuButton>
  );
}

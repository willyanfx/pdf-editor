import type { ReactNode } from "react";
import {
  Circle,
  Cloud,
  Hand,
  Highlighter,
  LineSquiggle,
  MessageSquare,
  Minus,
  MousePointer2,
  MoveUpRight,
  Pentagon,
  ScanSearch,
  ScanText,
  Square,
  Stamp,
  Strikethrough,
  TextCursor,
  Type,
  Underline,
} from "lucide-react";
import type { EditorMode } from "../store/useEditorStore";
import type { ToolGroup } from "../store/useToolGroupStore";
import { shortcutLabel } from "../lib/shortcuts";
import { Redact } from "./icons";

export type ToolInfo = {
  /** The name on its button. */
  name: string;
  /** How to use it, shown while it is on. */
  hint: string;
  icon: ReactNode;
  /** Id in lib/shortcuts.ts, when it has a key. */
  shortcut?: string;
};

/** What each tool is called, looks like and does. The tool row and the command
 * palette both read it, so a tool has one name and one icon everywhere. */
export const TOOLS: Record<EditorMode, ToolInfo> = {
  select: {
    name: "Select",
    hint: "Click anything you added to select it. Double-click text to edit it.",
    icon: <MousePointer2 />,
    shortcut: "tool-select",
  },
  hand: { name: "Hand", hint: "Drag to move around the page", icon: <Hand />, shortcut: "hand" },
  editText: {
    name: "Edit text",
    hint: "Click text or an image to change it",
    icon: <TextCursor />,
    shortcut: "tool-editText",
  },
  addText: {
    name: "Add text",
    hint: "Drag to draw a text box",
    icon: <Type />,
    shortcut: "tool-addText",
  },
  ocr: {
    name: "Scan a region",
    hint: "Drag a box around text to make it editable",
    icon: <ScanText />,
  },
  redact: {
    name: "Redact",
    hint: "Drag across text or an area to black it out",
    icon: <Redact />,
    shortcut: "tool-redact",
  },
  comment: {
    name: "Note",
    hint: "Click where the note should go",
    icon: <MessageSquare />,
    shortcut: "tool-comment",
  },
  highlight: {
    name: "Highlight",
    hint: "Drag across text to highlight it",
    icon: <Highlighter />,
    shortcut: "tool-highlight",
  },
  underline: {
    name: "Underline",
    hint: "Drag across text to underline it",
    icon: <Underline />,
    shortcut: "tool-underline",
  },
  strikeout: {
    name: "Strikeout",
    hint: "Drag across text to strike it out",
    icon: <Strikethrough />,
    shortcut: "tool-strikeout",
  },
  ink: {
    name: "Draw",
    hint: "Draw freehand on the page",
    icon: <LineSquiggle />,
    shortcut: "tool-ink",
  },
  line: { name: "Line", hint: "Drag to draw. Hold Shift to snap to 45°", icon: <Minus /> },
  arrow: { name: "Arrow", hint: "Drag to draw. Hold Shift to snap to 45°", icon: <MoveUpRight /> },
  rectangle: { name: "Rectangle", hint: "Drag to draw a rectangle", icon: <Square /> },
  oval: { name: "Oval", hint: "Drag to draw an oval", icon: <Circle /> },
  polygon: {
    name: "Polygon",
    hint: "Click each corner. Press Enter to finish",
    icon: <Pentagon />,
  },
  cloud: { name: "Cloud", hint: "Drag to draw a cloud", icon: <Cloud /> },
  stamp: { name: "Stamp", hint: "Click to place it, or drag to size it", icon: <Stamp /> },
  signZones: {
    name: "Find where to sign",
    hint: "Click a highlighted spot to sign there",
    icon: <ScanSearch />,
  },
};

export const SHAPE_MODES = ["line", "arrow", "rectangle", "oval", "polygon", "cloud"] as const;

/** A tool's tooltip: name, key, and what it does. */
export function toolTitle(mode: EditorMode): string {
  const { name, hint, shortcut } = TOOLS[mode];
  return `${name}${shortcut ? ` (${shortcutLabel(shortcut)})` : ""}: ${hint}`;
}

export const GROUP_LABEL: Record<ToolGroup, string> = {
  select: "Select",
  edit: "Edit",
  comment: "Comment",
  sign: "Sign",
  pages: "Pages",
  more: "More",
};

import { useEditorStore, type EditorMode } from "../store/useEditorStore";
import { useSettingsUi } from "../store/useSettingsUi";
import type { useEditorActions } from "../hooks/useEditorActions";
import { addBookmarkForCurrentPage } from "./bookmarkActions";
import { stepComment } from "./commentActions";
import { toggleFullscreen } from "./fullscreen";
import { closeTab, stepTab } from "./tabs";

/*
 * Every keyboard shortcut, once. The key handler in App runs this table, and
 * Settings, tooltips and the command palette print their keys from it, so what
 * the app says and what it does can't drift apart.
 *
 * A combo is "+"-separated: Mod is ⌘ on a Mac and Ctrl elsewhere.
 */

export type ShortcutContext = {
  actions: Pick<ReturnType<typeof useEditorActions>, "pickPdf">;
  togglePalette: () => void;
  toggleFind: () => void;
  download: () => void;
};

export type ShortcutGroup = "File" | "Edit" | "Tools" | "Notes" | "View" | "Help";

export type Shortcut = {
  id: string;
  group: ShortcutGroup;
  label: string;
  /** The first combo is the one shown; the rest also work. */
  keys: string[];
  /** Only with a document open. */
  needsDocument?: boolean;
  /** Works while the cursor is in a text field too. */
  whileTyping?: boolean;
  /** Absent for keys handled elsewhere (held Space, arrows), listed for reference. */
  run?: (ctx: ShortcutContext) => void;
};

const store = () => useEditorStore.getState();

const tool = (key: string, mode: EditorMode, label: string): Shortcut => ({
  id: `tool-${mode}`,
  group: "Tools",
  label,
  keys: [key],
  needsDocument: true,
  run: () => store().setMode(mode),
});

export const SHORTCUTS: Shortcut[] = [
  {
    id: "open",
    group: "File",
    label: "Open files",
    keys: ["Mod+O"],
    whileTyping: true,
    run: ({ actions }) => actions.pickPdf(),
  },
  {
    id: "download",
    group: "File",
    label: "Download the edited PDF",
    keys: ["Mod+S"],
    needsDocument: true,
    whileTyping: true,
    run: ({ download }) => download(),
  },
  {
    id: "tab-next",
    group: "File",
    label: "Next tab",
    keys: ["]"],
    run: () => stepTab(1),
  },
  {
    id: "tab-previous",
    group: "File",
    label: "Previous tab",
    keys: ["["],
    run: () => stepTab(-1),
  },
  {
    id: "tab-close",
    group: "File",
    label: "Close this file",
    keys: ["Alt+W"],
    needsDocument: true,
    run: () => void closeTab(),
  },

  {
    id: "undo",
    group: "Edit",
    label: "Undo",
    keys: ["Mod+Z"],
    run: () => store().undo(),
  },
  {
    id: "redo",
    group: "Edit",
    label: "Redo",
    keys: ["Mod+Shift+Z", "Ctrl+Y"],
    run: () => store().redo(),
  },
  {
    id: "find",
    group: "Edit",
    label: "Find and replace",
    keys: ["Mod+F"],
    needsDocument: true,
    run: ({ toggleFind }) => toggleFind(),
  },
  { id: "delete", group: "Edit", label: "Delete the selected item", keys: ["Delete", "Backspace"] },
  { id: "nudge", group: "Edit", label: "Move the selected item", keys: ["Arrows"] },
  { id: "nudge-far", group: "Edit", label: "Move it ten times as far", keys: ["Shift+Arrows"] },
  { id: "escape", group: "Edit", label: "Deselect, or put the tool down", keys: ["Esc"] },

  tool("V", "select", "Select"),
  { id: "hand", group: "Tools", label: "Pan the page (hold)", keys: ["Space"] },
  tool("E", "editText", "Edit text and images"),
  tool("T", "addText", "Add text"),
  tool("H", "highlight", "Highlight"),
  tool("U", "underline", "Underline"),
  tool("S", "strikeout", "Strike out"),
  tool("D", "ink", "Draw"),
  tool("R", "redact", "Redact"),

  { ...tool("C", "comment", "Add a note"), group: "Notes" },
  {
    id: "note-next",
    group: "Notes",
    label: "Next note or mark",
    keys: ["N"],
    needsDocument: true,
    run: () => stepComment(1),
  },
  {
    id: "note-previous",
    group: "Notes",
    label: "Previous note or mark",
    keys: ["Shift+N"],
    needsDocument: true,
    run: () => stepComment(-1),
  },
  { id: "note-done", group: "Notes", label: "Finish writing a note", keys: ["Mod+Enter", "Esc"] },
  {
    id: "bookmark",
    group: "Notes",
    label: "Bookmark this page",
    keys: ["Mod+B"],
    needsDocument: true,
    run: () => void addBookmarkForCurrentPage(),
  },

  {
    id: "zoom-in",
    group: "View",
    label: "Zoom in",
    keys: ["Mod++", "Mod+="],
    needsDocument: true,
    run: () => store().zoomIn(),
  },
  {
    id: "zoom-out",
    group: "View",
    label: "Zoom out",
    keys: ["Mod+-", "Mod+_"],
    needsDocument: true,
    run: () => store().zoomOut(),
  },
  {
    id: "zoom-reset",
    group: "View",
    label: "Zoom to 100%",
    keys: ["Mod+0"],
    needsDocument: true,
    run: () => store().resetZoom(),
  },
  {
    id: "fit-width",
    group: "View",
    label: "Fit the page width",
    keys: ["W"],
    needsDocument: true,
    run: () => store().setZoomPreset("fit-width"),
  },
  {
    id: "fit-page",
    group: "View",
    label: "Fit the whole page",
    keys: ["P"],
    needsDocument: true,
    run: () => store().setZoomPreset("fit-page"),
  },
  {
    id: "fullscreen",
    group: "View",
    label: "Full screen",
    keys: ["F"],
    needsDocument: true,
    run: () => void toggleFullscreen(),
  },

  {
    id: "palette",
    group: "Help",
    label: "Search tools and commands",
    keys: ["Mod+K"],
    whileTyping: true,
    run: ({ togglePalette }) => togglePalette(),
  },
  {
    id: "settings",
    group: "Help",
    label: "Settings",
    keys: ["Mod+,"],
    whileTyping: true,
    run: () => useSettingsUi.getState().open(),
  },
  {
    id: "shortcuts",
    group: "Help",
    label: "Keyboard shortcuts",
    keys: ["?"],
    run: () => useSettingsUi.getState().open("shortcuts"),
  },
];

type KeyPress = Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

/** Split a combo into its modifiers and key ("Mod++" is Mod and "+"). */
function parse(combo: string): { mods: string[]; key: string } {
  const parts = combo.split(/\+(?!$)/);
  return { mods: parts.slice(0, -1), key: parts[parts.length - 1] };
}

const isLetter = (key: string) => /^[a-z]$/i.test(key);

/** Whether a key press is `combo`. */
export function matchesCombo(combo: string, e: KeyPress): boolean {
  const { mods, key } = parse(combo);
  const command = mods.includes("Mod")
    ? e.metaKey || e.ctrlKey
    : mods.includes("Ctrl")
      ? e.ctrlKey && !e.metaKey
      : !e.metaKey && !e.ctrlKey;
  if (!command) return false;
  if (mods.includes("Alt") !== e.altKey) return false;
  // Shift is part of how a symbol is typed ("?" is Shift+/ on some keyboards and
  // not on others), so it only counts for letters.
  if (isLetter(key) && mods.includes("Shift") !== e.shiftKey) return false;
  // Alt+letter types a special character on a Mac; the physical key still says
  // which letter it was.
  if (mods.includes("Alt") && isLetter(key)) return e.code === `Key${key.toUpperCase()}`;
  return e.key.toLowerCase() === key.toLowerCase();
}

/** The shortcut a key press should run, if any. */
export function shortcutFor(
  e: KeyPress,
  state: { typing: boolean; hasDocument: boolean },
): Shortcut | null {
  return (
    SHORTCUTS.find(
      (s) =>
        s.run &&
        (!state.typing || s.whileTyping) &&
        (!s.needsDocument || state.hasDocument) &&
        s.keys.some((combo) => matchesCombo(combo, e)),
    ) ?? null
  );
}

export function isMac(): boolean {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
}

const MAC_SYMBOL: Record<string, string> = { Mod: "⌘", Ctrl: "⌃", Shift: "⇧", Alt: "⌥" };
const KEY_NAME: Record<string, string> = { Arrows: "Arrow keys", "-": "−" };

/** A combo as this computer's keyboard labels it: "⌘⇧Z" or "Ctrl+Shift+Z". */
export function formatCombo(combo: string, mac = isMac()): string {
  const { mods, key } = parse(combo);
  const name = KEY_NAME[key] ?? key;
  if (mac) {
    const symbols = mods.map((m) => MAC_SYMBOL[m]).join("");
    return name.length > 1 && symbols ? `${symbols} ${name}` : symbols + name;
  }
  return [...mods.map((m) => (m === "Mod" ? "Ctrl" : m)), name].join("+");
}

/** The keys to show for a shortcut, e.g. in a tooltip. */
export function shortcutLabel(id: string): string {
  const found = SHORTCUTS.find((s) => s.id === id);
  if (!found) throw new Error(`No shortcut "${id}"`);
  return formatCombo(found.keys[0]);
}

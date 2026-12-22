import { describe, expect, it } from "vite-plus/test";
import { SHORTCUTS, formatCombo, matchesCombo, shortcutFor } from "./shortcuts";

const press = (
  key: string,
  mods: Partial<Record<"meta" | "ctrl" | "alt" | "shift", true>> = {},
) => ({
  key,
  code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : "",
  metaKey: !!mods.meta,
  ctrlKey: !!mods.ctrl,
  altKey: !!mods.alt,
  shiftKey: !!mods.shift,
});
const idle = { typing: false, hasDocument: true };
const idOf = (e: ReturnType<typeof press>, state = idle) => shortcutFor(e, state)?.id;

describe("matchesCombo", () => {
  it("takes ⌘ or Ctrl for Mod", () => {
    expect(matchesCombo("Mod+K", press("k", { meta: true }))).toBe(true);
    expect(matchesCombo("Mod+K", press("k", { ctrl: true }))).toBe(true);
    expect(matchesCombo("Mod+K", press("k"))).toBe(false);
  });

  it("tells shifted letters apart but ignores Shift on symbols", () => {
    expect(matchesCombo("Shift+N", press("N", { shift: true }))).toBe(true);
    expect(matchesCombo("N", press("N", { shift: true }))).toBe(false);
    expect(matchesCombo("?", press("?", { shift: true }))).toBe(true);
    expect(matchesCombo("Mod++", press("+", { meta: true, shift: true }))).toBe(true);
  });

  it("reads Alt+letter from the physical key, which a Mac turns into a symbol", () => {
    const altW = { ...press("∑", { alt: true }), code: "KeyW" };
    expect(matchesCombo("Alt+W", altW)).toBe(true);
    // Windows and Linux report the plain letter.
    expect(matchesCombo("Alt+W", { ...press("w", { alt: true }), code: "KeyW" })).toBe(true);
    expect(matchesCombo("W", altW)).toBe(false);
  });

  it("leaves plain keys alone when a modifier is held", () => {
    expect(matchesCombo("C", press("c", { meta: true }))).toBe(false);
    expect(matchesCombo("Ctrl+Y", press("y", { meta: true }))).toBe(false);
  });
});

describe("shortcutFor", () => {
  it("tells undo from redo", () => {
    expect(idOf(press("z", { meta: true }))).toBe("undo");
    expect(idOf(press("Z", { meta: true, shift: true }))).toBe("redo");
    expect(idOf(press("y", { ctrl: true }))).toBe("redo");
  });

  it("only runs what is safe while typing", () => {
    const typing = { typing: true, hasDocument: true };
    expect(idOf(press("n"), typing)).toBeUndefined();
    expect(idOf(press("z", { meta: true }), typing)).toBeUndefined();
    expect(idOf(press("b", { meta: true }), typing)).toBeUndefined();
    expect(idOf(press("s", { meta: true }), typing)).toBe("download");
    expect(idOf(press("k", { meta: true }), typing)).toBe("palette");
  });

  it("needs a document for document keys", () => {
    const empty = { typing: false, hasDocument: false };
    expect(idOf(press("c"), empty)).toBeUndefined();
    expect(idOf(press("s", { meta: true }), empty)).toBeUndefined();
    expect(idOf(press("o", { meta: true }), empty)).toBe("open");
  });
});

describe("the table", () => {
  it("never gives one key press to two shortcuts", () => {
    const runnable = SHORTCUTS.filter((s) => s.run).flatMap((s) => s.keys);
    expect(new Set(runnable).size).toBe(runnable.length);
    expect(new Set(SHORTCUTS.map((s) => s.id)).size).toBe(SHORTCUTS.length);
  });

  it("prints keys the way each platform writes them", () => {
    expect(formatCombo("Mod+Shift+Z", true)).toBe("⌘⇧Z");
    expect(formatCombo("Mod+Shift+Z", false)).toBe("Ctrl+Shift+Z");
    expect(formatCombo("Mod++", true)).toBe("⌘+");
    expect(formatCombo("Mod+Enter", true)).toBe("⌘ Enter");
  });
});

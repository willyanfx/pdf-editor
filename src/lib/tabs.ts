import {
  captureDocument,
  isDocumentDirty,
  newDocument,
  showDocument,
  useEditorStore,
  type DocumentState,
} from "../store/useEditorStore";
import { askChoice } from "../store/useChoiceStore";
import { useTabsStore, type Tab } from "../store/useTabsStore";
import { usePageStampsUi } from "../store/usePageStampsUi";
import { useToastStore } from "../store/useToastStore";
import { useViewerStore } from "../store/useViewerStore";
import {
  dropAutosaveSlot,
  flushAutosave,
  setAutosaveSlot,
  takeRecovered,
  type RecoveryRecord,
} from "./autosave";
import { holdReason } from "./documentHold";

/*
 * Several documents open at once. The editor store always holds exactly one, the
 * one on screen; the others are parked here whole (edits, undo history, unlock
 * password) and swapped back in one step. Nothing else in the app needs to know:
 * it keeps working on "the document". Two rules make that safe: each tab has its
 * own autosave slot, saved before it is put away, and no swap happens while work
 * holds the document (documentHold.ts).
 */

const parked = new Map<string, DocumentState>();

const tabsState = () => useTabsStore.getState();

/** Why the document on screen can't be left right now, or null. */
function busyReason(): string | null {
  const { ocrBusy, ocrAllProgress, ocrAllRequest, ocrRequestPageIndex } = useEditorStore.getState();
  if (ocrBusy || ocrAllProgress || ocrAllRequest || ocrRequestPageIndex !== null) {
    return "Text is being extracted";
  }
  return holdReason();
}

function refuseWhileBusy(): boolean {
  const reason = busyReason();
  if (!reason) return false;
  useToastStore.getState().addToast(`${reason}. Try again when it’s done.`, "info");
  return true;
}

const describe = (id: string, doc: DocumentState): Tab => ({
  id,
  name: doc.file?.name ?? "Untitled",
  dirty: isDocumentDirty(doc),
});

/** Save and put away the document on screen, if there is one. */
function parkActive(): void {
  if (!useEditorStore.getState().file) return;
  void flushAutosave();
  const { activeId, tabs } = tabsState();
  const doc = captureDocument();
  // A document put in the store directly has no tab yet; it gets one now.
  if (activeId === null) return void addTab(doc);
  parked.set(activeId, doc);
  useTabsStore.setState({
    tabs: tabs.map((t) => (t.id === activeId ? describe(activeId, doc) : t)),
  });
}

/** Put a parked document on screen. */
function activate(id: string): void {
  const doc = parked.get(id);
  if (!doc) return;
  parked.delete(id);
  usePageStampsUi.getState().close();
  setAutosaveSlot(id);
  useTabsStore.setState({ activeId: id });
  showDocument(doc);
  // The viewer keeps its scroll position from one file to the next; go to the
  // page this document was on (the first, when it is new).
  useViewerStore.setState({ revealPage: doc.selectedPageIndex });
}

function addTab(doc: DocumentState, id: string = crypto.randomUUID()): string {
  parked.set(id, doc);
  useTabsStore.setState((s) => ({ tabs: [...s.tabs, describe(id, doc)] }));
  return id;
}

/** Open `file` in a tab of its own and show it. If the current document is busy,
 * the new tab waits in the strip instead of interrupting. `unsaved` marks a
 * document that exists nowhere else yet. */
export function openTab(file: File, { unsaved = false } = {}): void {
  const doc = newDocument(file);
  const id = addTab(unsaved ? { ...doc, revision: 1 } : doc);
  if (busyReason()) {
    useToastStore.getState().addToast(`“${file.name}” is open in another tab.`, "info");
    return;
  }
  parkActive();
  activate(id);
}

export function switchTab(id: string): void {
  if (id === tabsState().activeId || !parked.has(id) || refuseWhileBusy()) return;
  parkActive();
  activate(id);
}

/** Show the next (1) or previous (-1) tab, wrapping round. */
export function stepTab(delta: 1 | -1): void {
  const { tabs, activeId } = tabsState();
  if (tabs.length < 2) return;
  const at = tabs.findIndex((t) => t.id === activeId);
  switchTab(tabs[(at + delta + tabs.length) % tabs.length].id);
}

/** Whether a tab has changes that haven't been downloaded. */
function isTabDirty(tab: Tab): boolean {
  return tab.id === tabsState().activeId ? isDocumentDirty() : tab.dirty;
}

/** Whether leaving the page would lose anything, in any tab. */
export function hasUnsavedTabs(): boolean {
  return isDocumentDirty() || tabsState().tabs.some(isTabDirty);
}

/** Close tabs, asking once if any has changes to lose. Resolves false when the
 * user keeps them. */
async function closeTabs(ids: string[]): Promise<boolean> {
  const closesActive = ids.includes(tabsState().activeId ?? "");
  if (!ids.length || (closesActive && refuseWhileBusy())) return false;
  const dirty = tabsState().tabs.filter((t) => ids.includes(t.id) && isTabDirty(t));
  if (dirty.length) {
    const answer = await askChoice(
      dirty.length === 1 ? `Close “${nameOf(dirty[0])}”?` : `Close ${ids.length} tabs?`,
      dirty.length === 1
        ? "Your changes to it haven’t been downloaded and will be lost."
        : `${dirty.length} of them have changes that haven’t been downloaded and will be lost.`,
      [{ id: "close", label: "Close without saving", danger: true }],
    );
    if (answer !== "close") return false;
  }

  const { tabs, activeId } = tabsState();
  const left = tabs.filter((t) => !ids.includes(t.id));
  // The tab that slides into the closed one's place, as browsers do.
  const at = tabs.findIndex((t) => t.id === activeId);
  const next =
    tabs.slice(at + 1).find((t) => !ids.includes(t.id)) ??
    tabs.slice(0, Math.max(0, at)).findLast((t) => !ids.includes(t.id));
  useTabsStore.setState({ tabs: left });
  for (const id of ids) parked.delete(id);
  if (activeId !== null && ids.includes(activeId)) {
    if (next) activate(next.id);
    else {
      useTabsStore.setState({ activeId: null });
      usePageStampsUi.getState().close();
      showDocument(null);
    }
  }
  for (const id of ids) void dropAutosaveSlot(id);
  return true;
}

const nameOf = (tab: Tab): string =>
  (tab.id === tabsState().activeId ? useEditorStore.getState().file?.name : tab.name) ?? tab.name;

export function closeTab(id: string | null = tabsState().activeId): Promise<boolean> {
  return closeTabs(id === null ? [] : [id]);
}

/** Close every tab but `id` (default: the one on screen). */
export function closeOtherTabs(id: string | null = tabsState().activeId): Promise<boolean> {
  return closeTabs(
    tabsState()
      .tabs.map((t) => t.id)
      .filter((t) => t !== id),
  );
}

/** Reopen everything the last session left unsaved, each in its own tab. */
export function recoverWork(): void {
  if (refuseWhileBusy()) return;
  const records: RecoveryRecord[] = takeRecovered();
  if (!records.length) return;
  parkActive();
  const ids = records.map((r) => addTab(newDocument(r.file, r.snapshot), r.id));
  activate(ids[0]);
  useToastStore
    .getState()
    .addToast(
      ids.length === 1
        ? "Recovered your unsaved changes"
        : `Recovered unsaved changes to ${ids.length} documents`,
      "success",
    );
}

/** Exposed for unit tests only. */
export function __resetTabs(): void {
  parked.clear();
  useTabsStore.setState({ tabs: [], activeId: null });
}

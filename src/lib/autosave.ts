import { create } from "zustand";
import {
  getDocumentSnapshot,
  isDocumentDirty,
  useEditorStore,
  type DocumentSnapshot,
} from "../store/useEditorStore";

/**
 * Autosave + crash recovery. While a document is dirty we keep a recovery slot for
 * it in IndexedDB, one per tab: the source File (stored once, rewritten only when the File
 * identity changes — insert/merge swap it) plus a small meta record holding the
 * undoable snapshot. On the next start the user is offered to restore them all.
 *
 * Everything here fails soft: IndexedDB can be missing (private mode, old
 * browsers) or full, and autosave is a convenience, so errors only produce a
 * single console.warn.
 */

/** Debounce after the last change, and the longest a steady stream of changes
 * (e.g. typing) may postpone a save. */
export const AUTOSAVE_DEBOUNCE_MS = 1500;
const AUTOSAVE_MAX_WAIT_MS = 10_000;

const DB_NAME = "pdf-editor-recovery";
const STORE = "slots";

/** The slot used before tabs existed, whose keys carry no id. Also where work
 * goes while no tab has claimed a slot. */
const UNTABBED = "untabbed";
const fileKey = (id: string) => (id === UNTABBED ? "file" : `file:${id}`);
const metaKey = (id: string) => (id === UNTABBED ? "meta" : `meta:${id}`);
/** The slot a meta key belongs to, or null for any other key. */
function slotOfMetaKey(key: IDBValidKey): string | null {
  if (key === "meta") return UNTABBED;
  return typeof key === "string" && key.startsWith("meta:") ? key.slice(5) : null;
}

/** What's stored under a slot's meta key. `snapshot.file` is nulled — the File lives under
 * its own key so it isn't rewritten on every save. */
type RecoveryMeta = { fileName: string; savedAt: number; snapshot: DocumentSnapshot };

export type RecoveryRecord = RecoveryMeta & { id: string; file: File };

// ---------------------------------------------------------------------------
// IndexedDB wrapper (raw, promise-based)
// ---------------------------------------------------------------------------

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Could not open IndexedDB"));
    req.onblocked = () => reject(new Error("IndexedDB open was blocked"));
  });
}

/** Run `work` in one transaction and resolve with each request's result once
 * the transaction has committed. */
async function withStore(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest[],
): Promise<unknown[]> {
  const db = await openDb();
  try {
    return await new Promise<unknown[]>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const requests = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(requests.map((r) => r.result));
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    });
  } finally {
    db.close();
  }
}

async function putRecord(id: string, file: File | null, meta: RecoveryMeta): Promise<void> {
  // Both keys go in one transaction so a reader never sees a new file with an
  // old snapshot (or vice versa).
  await withStore("readwrite", (store) => {
    const reqs: IDBRequest[] = [];
    if (file) reqs.push(store.put(file, fileKey(id)));
    reqs.push(store.put(meta, metaKey(id)));
    return reqs;
  });
}

/** Every complete slot, most recently saved first. */
async function readRecords(): Promise<RecoveryRecord[]> {
  const [keys] = await withStore("readonly", (store) => [store.getAllKeys()]);
  const ids = (keys as IDBValidKey[]).map(slotOfMetaKey).filter((id) => id !== null);
  if (!ids.length) return [];
  const values = await withStore("readonly", (store) =>
    ids.flatMap((id) => [store.get(fileKey(id)), store.get(metaKey(id))]),
  );
  return ids
    .flatMap((id, i): RecoveryRecord[] => {
      const file = values[i * 2];
      const meta = values[i * 2 + 1] as RecoveryMeta | undefined;
      if (!(file instanceof Blob) || !meta || typeof meta !== "object") return [];
      // Blobs round-trip as Blob in some engines; normalise back to a File.
      const asFile =
        file instanceof File ? file : new File([file], meta.fileName, { type: "application/pdf" });
      return [{ ...meta, id, file: asFile }];
    })
    .sort((a, b) => b.savedAt - a.savedAt);
}

async function deleteRecords(ids: string[]): Promise<void> {
  await withStore("readwrite", (store) =>
    ids.flatMap((id) => [store.delete(fileKey(id)), store.delete(metaKey(id))]),
  );
}

let warned = false;
function warnOnce(err: unknown): void {
  if (warned) return;
  warned = true;
  console.warn("Autosave unavailable; unsaved changes won't survive a crash.", err);
}

// ---------------------------------------------------------------------------
// Autosave scheduling
// ---------------------------------------------------------------------------

type Slot = {
  id: string;
  /** The File currently stored in IDB, so an unchanged File isn't rewritten. */
  file: File | null;
  /** The (file, revision) last written, so a redundant flush is skipped. */
  written: { file: File; revision: number } | null;
  /** Bumped when the slot is emptied, so writes queued before that are dropped. */
  generation: number;
};

const newSlot = (id: string): Slot => ({ id, file: null, written: null, generation: 0 });
const slots = new Map<string, Slot>();
/** The slot of the document on screen. */
let slot: Slot = newSlot(UNTABBED);
/** Writes are serialised so a delete can't be overtaken by an older save. */
let queue: Promise<void> = Promise.resolve();
let timer: ReturnType<typeof setTimeout> | null = null;
let firstPendingAt: number | null = null;
/** Last session's work, waiting for the user's answer. Each keeps its own slot,
 * so new work never touches it. */
let pendingRecords: RecoveryRecord[] = [];

/** Say which tab is on screen. Its work goes to its own slot from now on, so
 * save the outgoing one first (flushAutosave). */
export function setAutosaveSlot(id: string): void {
  slot = slots.get(id) ?? newSlot(id);
  slots.set(id, slot);
}

/** Forget a slot's contents: the work is saved, or the user let it go. */
function emptySlots(targets: Slot[]): Promise<void> {
  for (const s of targets) {
    s.generation += 1;
    s.file = null;
    s.written = null;
  }
  const ids = targets.map((s) => s.id);
  queue = queue.then(() => deleteRecords(ids).catch(warnOnce));
  return queue;
}

/** A tab was closed: drop its saved work. */
export function dropAutosaveSlot(id: string): Promise<void> {
  const target = slots.get(id) ?? newSlot(id);
  slots.delete(id);
  return emptySlots([target]);
}

function clearTimer(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  firstPendingAt = null;
}

/** Save the open document now (no-op when clean or already saved). Resolves once the write has settled. */
export function flushAutosave(): Promise<void> {
  clearTimer();
  const state = useEditorStore.getState();
  if (!isDocumentDirty(state) || !state.file) return queue;
  const file = state.file;
  // The tab on screen may have changed by the time the queued write runs.
  const target = slot;
  if (target.written?.file === file && target.written.revision === state.revision) return queue;
  // Capture synchronously: the store keeps moving while the write is queued.
  const snapshot = { ...getDocumentSnapshot(), file: null };
  const revision = state.revision;
  const gen = target.generation;
  // Recorded up front so a flush that arrives while this write is in flight
  // (timer + pagehide) doesn't queue a duplicate.
  target.written = { file, revision };
  queue = queue.then(async () => {
    if (gen !== target.generation) return;
    try {
      await putRecord(target.id, target.file === file ? null : file, {
        fileName: file.name,
        savedAt: Date.now(),
        snapshot,
      });
      target.file = file;
    } catch (err) {
      // The File may or may not have landed; rewrite it next time.
      target.file = null;
      if (gen === target.generation) target.written = null;
      warnOnce(err);
    }
  });
  return queue;
}

function scheduleAutosave(): void {
  const now = Date.now();
  if (firstPendingAt === null) firstPendingAt = now;
  if (timer !== null) clearTimeout(timer);
  const wait = Math.min(
    AUTOSAVE_DEBOUNCE_MS,
    Math.max(0, firstPendingAt + AUTOSAVE_MAX_WAIT_MS - now),
  );
  timer = setTimeout(() => void flushAutosave(), wait);
}

/**
 * Wire autosave to the store and page lifecycle. Call once; returns a cleanup.
 * Saves ~1.5s after the last change and immediately when the tab is hidden or
 * the page is being unloaded.
 */
export function startAutosave(): () => void {
  const unsubscribe = useEditorStore.subscribe((state, prev) => {
    // A document that arrives already changed (a new combination, recovered
    // work) can have the same revision as the one it replaces on screen.
    if (state.revision === prev.revision && state.file === prev.file) return;
    if (!isDocumentDirty(state)) return;
    scheduleAutosave();
  });
  const onVisibility = () => {
    if (document.visibilityState === "hidden") void flushAutosave();
  };
  const onPageHide = () => void flushAutosave();
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", onPageHide);
  return () => {
    unsubscribe();
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", onPageHide);
    clearTimer();
  };
}

/** Call after the document was successfully downloaded: drop its recovery slot
 * (the work is saved). */
export function clearRecoveryAfterSave(): Promise<void> {
  clearTimer();
  void emptySlots([slot]);
  // Edits made while the export ran are still unsaved; keep protecting them.
  if (isDocumentDirty()) scheduleAutosave();
  return queue;
}

/** Mark the document saved as of `revision` (a successful download of the edited
 * PDF) and drop the recovery slot. */
export function markDocumentSaved(revision: number): void {
  useEditorStore.getState().markSaved(revision);
  void clearRecoveryAfterSave();
}

// ---------------------------------------------------------------------------
// Recovery prompt
// ---------------------------------------------------------------------------

type RecoveryInfo = { fileName: string; savedAt: number; count: number };

/** What the banner renders (the latest document, and how many there are); null
 * when there's nothing to offer. */
export const useRecoveryStore = create<{ info: RecoveryInfo | null }>(() => ({ info: null }));

/** Look for work left by the last session and, if found, show the prompt. */
export async function checkForRecovery(): Promise<void> {
  if (pendingRecords.length) return;
  let records: RecoveryRecord[] = [];
  try {
    records = await readRecords();
  } catch (err) {
    warnOnce(err);
  }
  // Leave out anything this session saved while we were looking.
  records = records.filter(({ id }) => {
    const own = id === slot.id ? slot : slots.get(id);
    return !own?.written && !own?.file;
  });
  if (!records.length || pendingRecords.length) return;
  pendingRecords = records;
  const [{ fileName, savedAt }] = records;
  useRecoveryStore.setState({ info: { fileName, savedAt, count: records.length } });
}

/** Hand over last session's work to be opened, and close the prompt. Each record
 * keeps its slot: open it in a tab with the same id. */
export function takeRecovered(): RecoveryRecord[] {
  const records = pendingRecords;
  pendingRecords = [];
  useRecoveryStore.setState({ info: null });
  for (const { id, file } of records) {
    // The slot already holds exactly this File; don't write it again.
    slots.set(id, { ...newSlot(id), file });
  }
  return records;
}

/** Throw last session's work away. */
export function discardPending(): Promise<void> {
  const ids = pendingRecords.map((r) => r.id);
  if (!ids.length) return queue;
  pendingRecords = [];
  useRecoveryStore.setState({ info: null });
  return emptySlots(ids.map(newSlot));
}

/** Human-friendly age: "a moment ago", "5 minutes ago", "2 hours ago", "3 days ago". */
export function formatRelativeTime(then: number, now: number = Date.now()): string {
  const minutes = Math.floor(Math.max(0, now - then) / 60_000);
  if (minutes < 1) return "a moment ago";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

// ---------------------------------------------------------------------------
// Test hooks
// ---------------------------------------------------------------------------

/** Exposed for unit tests only. */
export const __testing = {
  readRecords,
  clear: () => withStore("readwrite", (store) => [store.clear()]),
  reset(): void {
    clearTimer();
    slots.clear();
    slot = newSlot(UNTABBED);
    queue = Promise.resolve();
    pendingRecords = [];
    warned = false;
    useRecoveryStore.setState({ info: null });
  },
};

import { useEditorStore } from "../store/useEditorStore";
import { useCommentsUiStore } from "../store/useCommentsUiStore";
import { usePreferencesStore } from "../store/usePreferencesStore";
import { useTabsStore } from "../store/useTabsStore";
import { useViewerStore } from "../store/useViewerStore";
import { isWebGpuAvailable } from "./vlmOcr/env";

/** What this browser can and can't do that changes how the app behaves. */
export type Diagnostics = {
  /** AI OCR (Florence-2) needs WebGPU. */
  webgpu: boolean;
  /** OCR on several threads needs a cross-origin isolated page. */
  threads: boolean;
  /** Recovering unsaved work needs IndexedDB. */
  autosave: boolean;
  /** Bytes this site keeps in the browser; null when the browser won't say. */
  storageUsed: number | null;
};

function canOpenDatabase(): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open("pdf-editor-recovery");
      req.onsuccess = () => {
        req.result.close();
        resolve(true);
      };
      // The app creates this database itself; don't leave an empty one behind.
      req.onupgradeneeded = () => req.transaction?.abort();
      req.onerror = () => resolve(req.error?.name === "AbortError");
    } catch {
      resolve(false);
    }
  });
}

export async function readDiagnostics(): Promise<Diagnostics> {
  const estimate = await navigator.storage?.estimate?.().catch(() => null);
  return {
    webgpu: isWebGpuAvailable(),
    threads: globalThis.crossOriginIsolated === true,
    autosave: await canOpenDatabase(),
    storageUsed: estimate?.usage ?? null,
  };
}

/** A report to paste into a bug report. Leaves out file names and contents. */
export function describeDiagnostics(d: Diagnostics): string {
  const { file, numPages, edits, ocrEngine, documentPassword } = useEditorStore.getState();
  const yes = (value: boolean) => (value ? "yes" : "no");
  return [
    `Browser: ${navigator.userAgent}`,
    `Processor threads: ${navigator.hardwareConcurrency ?? "unknown"}`,
    `WebGPU: ${yes(d.webgpu)}`,
    `Multithreaded OCR: ${yes(d.threads)}`,
    `Autosave: ${yes(d.autosave)}`,
    `Storage used: ${d.storageUsed === null ? "unknown" : formatBytes(d.storageUsed)}`,
    `OCR engine: ${ocrEngine}`,
    `Open tabs: ${useTabsStore.getState().tabs.length}`,
    file
      ? `Document: ${numPages} pages, ${formatBytes(file.size)}, ${edits.length} edits, password: ${yes(documentPassword !== null)}`
      : "Document: none",
  ].join("\n");
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

const TESSERACT_DB = "keyval-store";
const TESSERACT_STORE = "keyval";

/** Delete Tesseract's language files. They sit in a database with a generic name
 * that another site on this origin could be using, so only its own keys go. */
async function deleteTesseractData(): Promise<void> {
  const known = await indexedDB.databases?.();
  if (!known?.some((d) => d.name === TESSERACT_DB)) return;
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open(TESSERACT_DB);
    open.onerror = () => reject(open.error ?? new Error("Could not open the OCR cache"));
    open.onsuccess = () => {
      const db = open.result;
      const finish = (err?: DOMException | null) => {
        db.close();
        if (err) reject(err);
        else resolve();
      };
      if (!db.objectStoreNames.contains(TESSERACT_STORE)) return finish();
      const tx = db.transaction(TESSERACT_STORE, "readwrite");
      const store = tx.objectStore(TESSERACT_STORE);
      const keys = store.getAllKeys();
      keys.onsuccess = () => {
        for (const key of keys.result) {
          if (typeof key === "string" && key.endsWith(".traineddata")) store.delete(key);
        }
      };
      tx.oncomplete = () => finish();
      tx.onerror = () => finish(tx.error);
    };
  });
}

/** Delete the OCR models the browser has kept. They download again when needed,
 * which also repairs one that arrived damaged. */
export async function deleteOcrModels(): Promise<void> {
  if (typeof caches !== "undefined") await caches.delete("transformers-cache");
  await deleteTesseractData();
}

/** Put every setting back to how a first visit has it. Documents are untouched. */
export function resetSettings(): void {
  const viewer = useViewerStore.getState();
  viewer.setThemeChoice("system");
  viewer.setPageLayout("single");
  viewer.setCoverPage(false);
  useEditorStore.getState().setOcrEngine("tesseract");
  useEditorStore.getState().resetZoom();
  usePreferencesStore.setState({ openSeveral: "ask", tabStrip: "auto" });
  useCommentsUiStore.setState({
    authorName: "",
    exportMode: "flatten",
    exportModeChosen: false,
    stampId: "Approved",
  });
}

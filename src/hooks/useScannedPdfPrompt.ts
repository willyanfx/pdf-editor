import { useEffect } from "react";
import { useEditorStore } from "../store/useEditorStore";
import { useToastStore } from "../store/useToastStore";
import { isLikelyScanned } from "../lib/scannedPdf";

/** Files already checked, so coming back to a tab doesn't prompt again. */
const checked = new WeakSet<File>();

/**
 * After a PDF opens, detect whether it's image-only (scanned) and, if so, prompt
 * the user once to run OCR — otherwise they'd see a page with no selectable or
 * clickable text and no hint that OCR exists. Runs once per opened document; cancels cleanly
 * if the document is replaced before detection finishes.
 */
export function useScannedPdfPrompt(file: File | null): void {
  useEffect(() => {
    if (!file) return;
    // Adding pages and undoing that also swap the File. Only a newly opened
    // document has no history yet, and only that one gets the prompt.
    const { _past, _future } = useEditorStore.getState();
    if (_past.length || _future.length || checked.has(file)) return;
    let cancelled = false;
    void isLikelyScanned(file).then((scanned) => {
      if (cancelled) return;
      checked.add(file);
      if (!scanned) return;
      useToastStore
        .getState()
        .addToast(
          "This looks like a scanned PDF. To edit its text, use Edit, then Scan to text.",
          "info",
          6000,
        );
    });
    return () => {
      cancelled = true;
    };
  }, [file]);
}

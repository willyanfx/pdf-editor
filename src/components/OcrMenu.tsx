import { File, Files, Loader2, ScanLine, ScanText } from "lucide-react";
import { useEditorStore } from "../store/useEditorStore";
import { useToastStore } from "../store/useToastStore";
import { isWebGpuAvailable } from "../lib/vlmOcr/env";
import { MenuButton, MenuItem } from "./MenuButton";

/** "Scan to text": which part of the document to read, and what reads it. Progress is
 * shown at the end of the tool row, so it stays in view with the menu closed. */
export function OcrMenu() {
  const mode = useEditorStore((s) => s.mode);
  const ocrEngine = useEditorStore((s) => s.ocrEngine);
  const setOcrEngine = useEditorStore((s) => s.setOcrEngine);
  const ocrBusy = useEditorStore((s) => s.ocrBusy);
  const selectedPageIndex = useEditorStore((s) => s.selectedPageIndex);
  const requestOcrPage = useEditorStore((s) => s.requestOcrPage);
  const requestOcrAll = useEditorStore((s) => s.requestOcrAll);
  const setMode = useEditorStore((s) => s.setMode);
  // Model-load progress lives in the global store so both this popover and the
  // live toast can read the same fraction without the popover needing to be open.
  const ocrModelLoad = useEditorStore((s) => s.ocrModelLoad);
  const setOcrModelLoad = useEditorStore((s) => s.setOcrModelLoad);

  const webgpu = isWebGpuAvailable();
  async function toggleVlmEngine() {
    if (ocrEngine === "florence2") {
      setOcrEngine("tesseract");
      return;
    }
    if (!webgpu) return;
    // Guard: if a load is already in flight (e.g. keyboard/programmatic call
    // while the pill is disabled), ignore — preloadVlmOcr would race anyway.
    if (ocrModelLoad !== null) return;

    setOcrEngine("florence2");

    const { preloadVlmOcr } = await import("../lib/vlmOcr");
    const { addProgressToast, updateToast, dismissToast, addToast } = useToastStore.getState();

    // Open a sticky progress toast at 0%; it will update live via onProgress.
    const toastId = addProgressToast("Loading AI OCR model (first time ~275 MB)…", "info");

    // Signal the popover bar to appear at 0.
    setOcrModelLoad({ fraction: 0 });

    try {
      await preloadVlmOcr((fraction) => {
        // Both consumers update from the same callback — one set() call each.
        setOcrModelLoad({ fraction });
        updateToast(toastId, {
          progress: fraction,
          message:
            fraction < 1
              ? `Loading AI OCR model… ${Math.round(fraction * 100)}%`
              : "AI OCR model ready",
        });
      });

      // Model is ready. If onProgress never fired (already cached), the fraction
      // stays at 0 — push it to 1 so the bar doesn't flash a stuck state.
      updateToast(toastId, { progress: 1, message: "AI OCR model ready" });

      // Brief display of the "ready" state, then auto-dismiss.
      setTimeout(() => dismissToast(toastId), 1800);

      // Clear the popover bar — no loading in flight any more.
      setOcrModelLoad(null);
    } catch {
      dismissToast(toastId);
      setOcrModelLoad(null);
      addToast("Could not load the AI OCR model; reverting to standard OCR.", "error");
      setOcrEngine("tesseract");
    }
  }

  async function togglePaddleEngine() {
    if (ocrEngine === "paddle") {
      setOcrEngine("tesseract");
      return;
    }
    // A load already in flight (e.g. switching engines mid-download) — ignore.
    if (ocrModelLoad !== null) return;

    setOcrEngine("paddle");

    const { preloadPaddleOcr } = await import("../lib/vlmOcr/paddleOcr");
    const { addProgressToast, updateToast, dismissToast, addToast } = useToastStore.getState();

    // PaddleOCR models are small but loading is not granularly reported, so this
    // is an indeterminate-style toast that fills once on ready.
    const toastId = addProgressToast("Loading PaddleOCR models…", "info");
    setOcrModelLoad({ fraction: 0 });

    try {
      await preloadPaddleOcr((fraction) => {
        setOcrModelLoad({ fraction });
        updateToast(toastId, {
          progress: fraction,
          message: fraction < 1 ? "Loading PaddleOCR models…" : "PaddleOCR ready",
        });
      });
      updateToast(toastId, { progress: 1, message: "PaddleOCR ready" });
      setTimeout(() => dismissToast(toastId), 1800);
      setOcrModelLoad(null);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("[paddleocr] model load failed:", err);
      dismissToast(toastId);
      setOcrModelLoad(null);
      addToast("Could not load PaddleOCR models; reverting to standard OCR.", "error");
      setOcrEngine("tesseract");
    }
  }

  return (
    <MenuButton
      label="Scan to text"
      title="Turn scanned pages and pictures into text you can edit"
      menuClassName="ocr-menu"
      active={ocrBusy || mode === "ocr"}
      menu={(close) => {
        const pick = (run: () => void) => () => {
          close();
          run();
        };
        return (
          <>
            <MenuItem icon={<ScanLine />} disabled={ocrBusy} onClick={pick(() => setMode("ocr"))}>
              Part of a page…
            </MenuItem>
            <MenuItem
              icon={<File />}
              disabled={ocrBusy}
              onClick={pick(() => requestOcrPage(selectedPageIndex))}
            >
              This page
            </MenuItem>
            <MenuItem icon={<Files />} disabled={ocrBusy} onClick={pick(requestOcrAll)}>
              All pages
            </MenuItem>
            <span className="menu-label">Read with</span>
            <div className="ocr-engine-pills">
              <button
                type="button"
                className={ocrEngine === "tesseract" ? "ocr-engine-pill active" : "ocr-engine-pill"}
                aria-pressed={ocrEngine === "tesseract"}
                disabled={ocrBusy}
                onClick={() => setOcrEngine("tesseract")}
              >
                Standard
              </button>
              <button
                type="button"
                className={ocrEngine === "florence2" ? "ocr-engine-pill active" : "ocr-engine-pill"}
                aria-pressed={ocrEngine === "florence2"}
                // Disable during load so the user cannot cancel/double-toggle mid-download.
                disabled={!webgpu || ocrBusy || ocrModelLoad !== null}
                aria-disabled={!webgpu || ocrModelLoad !== null || undefined}
                title={!webgpu ? "Requires WebGPU (unavailable in this browser)" : undefined}
                onClick={() => void toggleVlmEngine()}
              >
                {ocrModelLoad !== null && ocrEngine === "florence2" ? (
                  <>
                    <Loader2 size={12} className="ocr-spinner" aria-hidden="true" />
                    {Math.round(ocrModelLoad.fraction * 100)}%
                  </>
                ) : (
                  "AI (Florence-2)"
                )}
              </button>
              <button
                type="button"
                className={ocrEngine === "paddle" ? "ocr-engine-pill active" : "ocr-engine-pill"}
                aria-pressed={ocrEngine === "paddle"}
                // PaddleOCR has a WASM fallback, so it works without WebGPU.
                disabled={ocrBusy || ocrModelLoad !== null}
                aria-disabled={ocrModelLoad !== null || undefined}
                title="PaddleOCR.js — small detection+recognition models (beta)"
                onClick={() => void togglePaddleEngine()}
              >
                {ocrModelLoad !== null && ocrEngine === "paddle" ? (
                  <>
                    <Loader2 size={12} className="ocr-spinner" aria-hidden="true" />
                    Loading…
                  </>
                ) : (
                  "PaddleOCR (beta)"
                )}
              </button>
            </div>

            {/* Model-load progress bar — shown between engine pills and divider
                only while the Florence-2 model is downloading/loading. */}
            {ocrModelLoad !== null && (
              <div className="ocr-model-load">
                <div
                  className="ocr-model-load-bar"
                  style={{ width: `${Math.round(ocrModelLoad.fraction * 100)}%` }}
                  role="progressbar"
                  aria-valuenow={Math.round(ocrModelLoad.fraction * 100)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="AI model download progress"
                />
              </div>
            )}

            {/* Hint shown only when WebGPU is absent so the user knows why AI is grayed. */}
            {!webgpu && (
              <p className="ocr-menu-hint">AI OCR needs WebGPU, unavailable in this browser.</p>
            )}
          </>
        );
      }}
    >
      <ScanText />
      <span>Scan to text</span>
    </MenuButton>
  );
}

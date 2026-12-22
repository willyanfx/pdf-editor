import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { useEditorStore } from "../store/useEditorStore";
import { usePageSelectionStore } from "../store/usePageSelectionStore";
import { useEditorActions } from "../hooks/useEditorActions";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { inVisibleOrder } from "../lib/pageRemap";
import {
  describeSize,
  inUnit,
  localUnit,
  MAX_SIDE,
  MIN_SIDE,
  oriented,
  PAGE_PRESETS,
  POINTS_PER,
  presetOf,
  type PageSize,
  type Unit,
} from "../lib/pageSizes";

type Scope = "page" | "selected" | "all";
type Orientation = "keep" | "portrait" | "landscape";

/** Change the size of one page, the selected pages or all of them. */
export function PageSizeDialog() {
  const target = usePageSelectionStore((s) => s.resizeTarget);
  const file = useEditorStore((s) => s.file);
  if (!target || !file) return null;
  return <Dialog page={target.page} initialScope={target.scope} file={file} />;
}

function Dialog({ page, initialScope, file }: { page: number; initialScope: Scope; file: File }) {
  const pageOrder = useEditorStore((s) => s.pageOrder);
  const selection = usePageSelectionStore((s) => s.selected);
  const { resizePages, startPageResize } = useEditorActions();
  const selected = inVisibleOrder(pageOrder, selection);

  const [scope, setScope] = useState<Scope>(initialScope);
  const [current, setCurrent] = useState<PageSize | null>(null);
  const [unit, setUnit] = useState<Unit>(() => localUnit(navigator.language));
  const [preset, setPreset] = useState(unit === "in" ? "letter" : "a4");
  const [orientation, setOrientation] = useState<Orientation>("keep");
  const [custom, setCustom] = useState({ width: "", height: "" });
  const [fit, setFit] = useState(true);
  const [busy, setBusy] = useState(false);

  const onClose = () => {
    if (!busy) usePageSelectionStore.setState({ resizeTarget: null });
  };
  const trapRef = useFocusTrap<HTMLDivElement>(true, onClose);

  // The size the page has now: shown, and what a custom size starts from.
  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        const { loadPdf } = await import("../lib/pageOrganize");
        const { seenSize } = await import("../lib/pageResize");
        const { documentPassword, pageOps } = useEditorStore.getState();
        const doc = await loadPdf(file, documentPassword ?? undefined);
        const op = pageOps.find((o) => o.pageIndex === page);
        if (!gone) setCurrent(seenSize(doc.getPage(page), op));
      } catch {
        // The dialog works without it; applying reports what is wrong.
      }
    })();
    return () => {
      gone = true;
    };
  }, [file, page]);

  const isCustom = preset === "custom";
  const pages = scope === "page" ? [page] : scope === "selected" ? selected : pageOrder;
  const typed = {
    width: Number(custom.width) * POINTS_PER[unit],
    height: Number(custom.height) * POINTS_PER[unit],
  };
  // Rounding in the fields may put a limit itself a hair outside.
  const inRange = (side: number) => side >= MIN_SIDE - 0.5 && side <= MAX_SIDE + 0.5;
  const valid = !isCustom || (inRange(typed.width) && inRange(typed.height));

  function choosePreset(id: string) {
    if (id === "custom" && !custom.width) {
      const from = current ?? PAGE_PRESETS.find((p) => p.id === preset)!.size;
      setCustom({ width: inUnit(from.width, unit), height: inUnit(from.height, unit) });
    }
    setPreset(id);
  }

  function chooseUnit(next: Unit) {
    const convert = (value: string) =>
      value && Number.isFinite(Number(value)) ? inUnit(Number(value) * POINTS_PER[unit], next) : "";
    setCustom({ width: convert(custom.width), height: convert(custom.height) });
    setUnit(next);
  }

  async function submit() {
    if (!valid || busy) return;
    const size = isCustom
      ? typed
      : oriented(PAGE_PRESETS.find((p) => p.id === preset)!.size, orientation === "landscape");
    setBusy(true);
    const keepOrientation = !isCustom && orientation === "keep";
    const done = await resizePages(pages, size, { fit, keepOrientation }, page);
    setBusy(false);
    if (done) usePageSelectionStore.setState({ resizeTarget: null });
  }

  const radio = (name: string, checked: boolean, label: string, onChange: () => void) => (
    <label key={label} className="export-opt">
      <input type="radio" name={name} checked={checked} onChange={onChange} />
      {label}
    </label>
  );

  const known = current && PAGE_PRESETS.find((p) => p.id === presetOf(current));

  return (
    <>
      <div className="palette-backdrop" onClick={onClose} />
      <div
        ref={trapRef}
        className="split-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="page-size-title"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="sig-header">
            <span id="page-size-title">Page size</span>
            <button
              type="button"
              className="sig-close"
              onClick={onClose}
              aria-label="Close"
              disabled={busy}
            >
              <X size={16} />
            </button>
          </div>
          <p className="split-hint">
            Page {pageOrder.indexOf(page) + 1} is{" "}
            {current ? describeSize(current, unit) : "being measured…"}
            {known && ` (${known.label.split(" (")[0]})`}
          </p>

          <fieldset className="export-fieldset" disabled={busy}>
            <legend>Pages</legend>
            {radio("size-scope", scope === "page", `Page ${pageOrder.indexOf(page) + 1}`, () =>
              setScope("page"),
            )}
            {selected.length > 0 &&
              radio("size-scope", scope === "selected", `Selected pages (${selected.length})`, () =>
                setScope("selected"),
              )}
            {pageOrder.length > 1 &&
              radio("size-scope", scope === "all", `All pages (${pageOrder.length})`, () =>
                setScope("all"),
              )}
          </fieldset>

          <label className="export-opt">
            New size
            <select value={preset} disabled={busy} onChange={(e) => choosePreset(e.target.value)}>
              {PAGE_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
              <option value="custom">Custom…</option>
            </select>
          </label>

          {isCustom ? (
            <div className="export-opt page-size-custom">
              <label>
                Width
                <input
                  type="number"
                  step="any"
                  value={custom.width}
                  disabled={busy}
                  aria-invalid={!inRange(typed.width)}
                  onChange={(e) => setCustom({ ...custom, width: e.target.value })}
                />
              </label>
              <label>
                Height
                <input
                  type="number"
                  step="any"
                  value={custom.height}
                  disabled={busy}
                  aria-invalid={!inRange(typed.height)}
                  onChange={(e) => setCustom({ ...custom, height: e.target.value })}
                />
              </label>
              <select
                value={unit}
                disabled={busy}
                aria-label="Unit"
                onChange={(e) => chooseUnit(e.target.value as Unit)}
              >
                <option value="in">inches</option>
                <option value="mm">mm</option>
              </select>
            </div>
          ) : (
            <fieldset className="export-fieldset" disabled={busy}>
              <legend>Orientation</legend>
              {radio("size-turn", orientation === "keep", "Same as now", () =>
                setOrientation("keep"),
              )}
              {radio("size-turn", orientation === "portrait", "Portrait", () =>
                setOrientation("portrait"),
              )}
              {radio("size-turn", orientation === "landscape", "Landscape", () =>
                setOrientation("landscape"),
              )}
            </fieldset>
          )}
          {isCustom && scope === "page" && (
            <p className="split-hint">
              <button
                type="button"
                className="page-size-drag"
                disabled={busy}
                onClick={() => {
                  onClose();
                  startPageResize(page);
                }}
              >
                Drag the edges on the page instead
              </button>
            </p>
          )}
          {!valid && (
            <p className="split-hint" role="alert">
              Each side must be between {inUnit(MIN_SIDE, unit)} and {inUnit(MAX_SIDE, unit)} {unit}
              .
            </p>
          )}

          <fieldset className="export-fieldset" disabled={busy}>
            <legend>What’s on the page</legend>
            {radio("size-fit", fit, "Scale to fit the new size", () => setFit(true))}
            {radio("size-fit", !fit, "Keep its size (may be cut off)", () => setFit(false))}
          </fieldset>

          <div className="sig-actions">
            <button type="button" className="sig-cancel" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="sig-insert" disabled={busy || !valid}>
              {busy ? "Changing…" : "Change size"}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}

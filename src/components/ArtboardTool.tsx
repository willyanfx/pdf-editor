import { useEffect, useRef, useState } from "react";
import { useEditorStore } from "../store/useEditorStore";
import { useViewerStore } from "../store/useViewerStore";
import { useEditorActions } from "../hooks/useEditorActions";
import {
  dragHandle,
  handleCursor,
  HANDLES,
  moveFrame,
  newPaper,
  sizeFrame,
  type Handle,
} from "../lib/artboard";
import { pointerOnPage } from "../lib/layerPointer";
import { VIEWER_WIDTH, type ScreenRect } from "../lib/pdfGeometry";
import {
  inUnit,
  isLandscape,
  localUnit,
  MAX_SIDE,
  MIN_SIDE,
  oriented,
  PAGE_PRESETS,
  POINTS_PER,
  presetOf,
  type Unit,
} from "../lib/pageSizes";
import { PageToolBar } from "./PageToolBar";

/** How close, on screen, an edge sticks to where the page's edge is. */
const SNAP_PX = 6;
/** Screen room kept below the page for the tool's bar and the view controls. */
const BAR_ROOM = 175;

/**
 * Resize a page by dragging its edges, like an artboard: what is on the page stays
 * where it is, and the page grows or shrinks around it. The bar shows the size,
 * takes a typed or standard one, and applies it.
 */
export function ArtboardTool({
  pageIndex,
  pageHeight,
  rotation,
  pageWidthPt,
}: {
  pageIndex: number;
  pageHeight: number;
  /** The turn made here, which the overlay follows. */
  rotation: number;
  /** The page's width in points, before that turn. */
  pageWidthPt: number;
}) {
  const zoom = useEditorStore((s) => s.zoom);
  const { reframePage, openPageSize } = useEditorActions();
  const layerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    handle: Handle | null;
    from: { x: number; y: number };
    frame: ScreenRect;
  } | null>(null);
  const [unit, setUnit] = useState<Unit>(() => localUnit(navigator.language));
  const [draft, setDraft] = useState<{ side: "width" | "height"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const page = { width: VIEWER_WIDTH, height: pageHeight };
  // Starts at what is shown: the page, or the part a crop left of it.
  const [initial] = useState<ScreenRect>(() => {
    const crop = useEditorStore.getState().pageOps.find((o) => o.pageIndex === pageIndex)?.crop;
    if (!crop) return { x: 0, y: 0, ...page };
    return {
      x: crop.left,
      y: crop.top,
      width: page.width - crop.left - crop.right,
      height: page.height - crop.top - crop.bottom,
    };
  });
  const [frame, setFrame] = useState(initial);

  const quarter = rotation % 180 !== 0;
  const toPoints = pageWidthPt / VIEWER_WIDTH;
  const min = MIN_SIDE / toPoints;
  const max = MAX_SIDE / toPoints;
  // As the user sees it, so sides swap on a page they turned.
  const size = {
    width: (quarter ? frame.height : frame.width) * toPoints,
    height: (quarter ? frame.width : frame.height) * toPoints,
  };
  const changed = (["x", "y", "width", "height"] as const).some(
    (k) => Math.abs(frame[k] - initial[k]) > 0.01,
  );

  const close = () => useViewerStore.setState({ pageTool: null });

  // Show the whole page with room to pull its edges, then go back to the user's zoom.
  useEffect(() => {
    const { file, zoom, zoomPreset, zoomBeforeFit } = useEditorStore.getState();
    const stage = layerRef.current?.closest(".pdf-wrapper");
    const shownWidth = quarter ? pageHeight : VIEWER_WIDTH;
    const shownHeight = quarter ? VIEWER_WIDTH : pageHeight;
    if (stage) {
      // The sidebar lies over the stage's left padding.
      const { paddingLeft, paddingRight } = getComputedStyle(stage);
      const room = stage.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
      const fits = Math.min(
        (room * 0.84) / shownWidth,
        (stage.clientHeight - BAR_ROOM) / shownHeight,
      );
      // Set directly: in a short window this is less than people can zoom out to.
      if (fits < zoom) {
        const least = Math.max(0.2, Math.floor(fits * 100) / 100);
        // The user's own zoom stays the one that is saved, should the page be reloaded.
        useEditorStore.setState({
          zoom: least,
          zoomPreset: null,
          zoomBeforeFit: zoomBeforeFit ?? zoom,
        });
      }
    }
    const settle = requestAnimationFrame(() => useEditorStore.getState().scrollToPage?.(pageIndex));
    return () => {
      cancelAnimationFrame(settle);
      useEditorStore.setState({ zoom, zoomPreset, zoomBeforeFit });
      requestAnimationFrame(() => {
        const now = useEditorStore.getState();
        // Another tab, or the resized file, finds its own place.
        if (now.file === file) now.scrollToPage?.(pageIndex);
      });
    };
    // Only on opening: the page can't be turned meanwhile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function apply() {
    if (!changed) return close();
    setBusy(true);
    const done = await reframePage(pageIndex, {
      left: frame.x,
      top: frame.y,
      right: page.width - frame.x - frame.width,
      bottom: page.height - frame.y - frame.height,
    });
    setBusy(false);
    if (done) close();
  }

  function setSize(next: { width: number; height: number }) {
    const across = next.width / toPoints;
    const down = next.height / toPoints;
    setFrame((f) =>
      sizeFrame(f, quarter ? { width: down, height: across } : { width: across, height: down }),
    );
  }

  function start(e: React.PointerEvent, handle: Handle | null) {
    if (e.button !== 0 || busy) return;
    e.preventDefault();
    e.stopPropagation();
    // Leave the field being typed in, so it shows the size being dragged.
    (document.activeElement as HTMLElement | null)?.blur?.();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { handle, from: pointerOnPage(e, layerRef.current!, pageIndex), frame };
  }

  function move(e: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag) return;
    const now = pointerOnPage(e, layerRef.current!, pageIndex);
    const delta = { x: now.x - drag.from.x, y: now.y - drag.from.y };
    const snap = SNAP_PX / zoom;
    setFrame(
      drag.handle
        ? dragHandle(drag.frame, drag.handle, delta, {
            page,
            snap,
            min,
            max,
            proportional: e.shiftKey,
            fromCentre: e.altKey,
          })
        : moveFrame(drag.frame, delta, page, snap),
    );
  }

  const end = () => {
    dragRef.current = null;
  };
  const dragging = { onPointerMove: move, onPointerUp: end, onPointerCancel: end };

  const typedOk = (text: string) => {
    const points = Number(text) * POINTS_PER[unit];
    // Rounding in the field may put a limit itself a hair outside.
    return points >= MIN_SIDE - 0.5 && points <= MAX_SIDE + 0.5;
  };
  const field = (side: "width" | "height", label: string) => (
    <label>
      {label}
      <input
        type="number"
        step="any"
        aria-label={side === "width" ? "Width" : "Height"}
        value={draft?.side === side ? draft.text : inUnit(size[side], unit)}
        aria-invalid={draft?.side === side && !typedOk(draft.text)}
        disabled={busy}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const text = e.target.value;
          setDraft({ side, text });
          if (typedOk(text)) setSize({ ...size, [side]: Number(text) * POINTS_PER[unit] });
        }}
        onBlur={() => setDraft(null)}
      />
    </label>
  );

  return (
    <>
      <div
        ref={layerRef}
        className="artboard"
        style={{ transform: rotation ? `rotate(${rotation}deg)` : undefined }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {newPaper(frame, page).map((r) => (
          <div
            key={`${r.x},${r.y}`}
            className="artboard-paper"
            style={{ left: r.x, top: r.y, width: r.width, height: r.height }}
          />
        ))}
        <div
          className="artboard-frame"
          style={{
            left: frame.x,
            top: frame.y,
            width: frame.width,
            height: frame.height,
            outlineWidth: 2 / zoom,
          }}
          onPointerDown={(e) => start(e, null)}
          {...dragging}
        />
        {HANDLES.map((h) => (
          <div
            key={`${h.x},${h.y}`}
            className="artboard-handle"
            data-handle={`${h.x},${h.y}`}
            style={{
              left: frame.x + (frame.width * (h.x + 1)) / 2,
              top: frame.y + (frame.height * (h.y + 1)) / 2,
              transform: `translate(-50%, -50%) scale(${1 / zoom})`,
              cursor: handleCursor(h, rotation),
            }}
            onPointerDown={(e) => start(e, h)}
            {...dragging}
          />
        ))}
      </div>
      <PageToolBar
        label="Page size"
        applyLabel={busy ? "Resizing…" : "Resize"}
        canApply={changed && (!draft || typedOk(draft.text))}
        busy={busy}
        onApply={() => void apply()}
        onCancel={close}
      >
        <select
          aria-label="Standard size"
          value={presetOf(size) ?? "custom"}
          disabled={busy}
          onChange={(e) => {
            const preset = PAGE_PRESETS.find((p) => p.id === e.target.value);
            if (preset) setSize(oriented(preset.size, isLandscape(size)));
          }}
        >
          <option value="custom" disabled>
            Custom
          </option>
          {PAGE_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label.split(" (")[0]}
            </option>
          ))}
        </select>
        {field("width", "W")}
        {field("height", "H")}
        <select
          aria-label="Unit"
          value={unit}
          disabled={busy}
          onChange={(e) => setUnit(e.target.value as Unit)}
        >
          <option value="in">in</option>
          <option value="mm">mm</option>
        </select>
        <button
          type="button"
          title="Scale what’s on the page, or resize several pages"
          disabled={busy}
          onClick={() => {
            close();
            openPageSize(pageIndex);
          }}
        >
          More options…
        </button>
      </PageToolBar>
    </>
  );
}

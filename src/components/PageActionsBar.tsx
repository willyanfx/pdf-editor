import { useRef, useState } from "react";
import { RotateCcw, RotateCw, Crop, Scaling, Trash2, Undo2 } from "lucide-react";
import { useEditorStore, type PageOp } from "../store/useEditorStore";
import { useViewerStore } from "../store/useViewerStore";
import { useEditorActions } from "../hooks/useEditorActions";
import { pointerOnPage } from "../lib/layerPointer";
import { normalizeQuarterTurn } from "../lib/pageStampsModel";
import { ArtboardTool } from "./ArtboardTool";
import { PageToolBar } from "./PageToolBar";
import { VIEWER_WIDTH, type ScreenRect } from "../lib/pdfGeometry";

type Props = {
  pageIndex: number;
  /** The page's height before any turn made here, in page space. */
  pageHeight: number;
  /** The page's width in points, or null until it has loaded. */
  pageWidthPt: number | null;
};

/** The smallest side a crop can leave. */
const MIN_CROP = 10;
/** Gap between the bar and the page's corner, in screen px. */
const BAR_INSET = 6;

const between = (value: number, max: number) => Math.min(Math.max(0, value), max);

/** How far the visible page's top right corner is in from the top right of the
 * space it takes unturned, in page space (negative is outside it). */
function shownCorner(pageHeight: number, rotation: number, crop: PageOp["crop"]) {
  const half = { x: VIEWER_WIDTH / 2, y: pageHeight / 2 };
  const { top, right, bottom, left } = crop ?? { top: 0, right: 0, bottom: 0, left: 0 };
  // Distances from the centre, which turning keeps, to the edge on each side.
  const sides = [half.y - top, half.x - right, half.y - bottom, half.x - left];
  const turns = normalizeQuarterTurn(rotation) / 90;
  const at = (side: number) => sides[(side - turns + 4) % 4];
  return { top: half.y - at(0), right: half.x - at(1) };
}

/**
 * Toolbar on the selected page: rotate, crop, page size, reset and delete.
 * Crop and page size take over the page until they are applied or cancelled.
 */
export function PageActionsBar({ pageIndex, pageHeight, pageWidthPt }: Props) {
  const isCurrent = useEditorStore((s) => s.selectedPageIndex === pageIndex);
  // A selected box may be under the bar, which would then take its drags.
  const editing = useEditorStore(
    (s) =>
      s.selectedEditId !== null &&
      s.edits.some((e) => e.id === s.selectedEditId && e.pageIndex === pageIndex),
  );
  const op = useEditorStore((s) => s.pageOps.find((o) => o.pageIndex === pageIndex));
  const isOnlyPage = useEditorStore((s) => (s.pageOrder.length || s.numPages) <= 1);
  const zoom = useEditorStore((s) => s.zoom);
  const setPageOp = useEditorStore((s) => s.setPageOp);
  const tool = useViewerStore((s) => (s.pageTool?.page === pageIndex ? s.pageTool.kind : null));
  const { rotatePage, deletePage, startPageResize } = useEditorActions();

  const rotation = op?.rotation ?? 0;
  if (tool === "crop") {
    return <CropTool pageIndex={pageIndex} pageHeight={pageHeight} rotation={rotation} />;
  }
  if (tool === "size" && pageWidthPt) {
    return <ArtboardTool {...{ pageIndex, pageHeight, rotation, pageWidthPt }} />;
  }

  if (!isCurrent || editing) return null;

  // The same size on screen at any zoom, in the corner of the page as it is shown.
  const corner = shownCorner(pageHeight, rotation, op?.crop);
  const place = {
    top: corner.top + BAR_INSET / zoom,
    right: corner.right + BAR_INSET / zoom,
    transform: `scale(${1 / zoom})`,
  };

  return (
    <div className="page-actions-bar" style={place} onMouseDown={(e) => e.stopPropagation()}>
      <button
        type="button"
        title="Rotate left"
        aria-label="Rotate page left"
        onClick={() => rotatePage(-90, pageIndex)}
      >
        <RotateCcw size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        title="Rotate right"
        aria-label="Rotate page right"
        onClick={() => rotatePage(90, pageIndex)}
      >
        <RotateCw size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        title="Crop page"
        aria-label="Crop page"
        onClick={() => {
          useEditorStore.getState().selectEdit(null);
          useViewerStore.setState({ pageTool: { page: pageIndex, kind: "crop" } });
        }}
      >
        <Crop size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        title="Page size"
        aria-label="Change page size"
        disabled={!pageWidthPt}
        onClick={() => startPageResize(pageIndex)}
      >
        <Scaling size={15} aria-hidden="true" />
      </button>
      {((op && op.rotation % 360 !== 0) || op?.crop) && (
        <button
          type="button"
          title="Undo rotation and crop"
          aria-label="Undo this page's rotation and crop"
          onClick={() => setPageOp(pageIndex, { rotation: 0, crop: undefined })}
        >
          <Undo2 size={15} aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        className="danger"
        title={isOnlyPage ? "Can’t delete the only page" : "Delete page"}
        aria-label="Delete page"
        disabled={isOnlyPage}
        onClick={() => deletePage(pageIndex)}
      >
        <Trash2 size={15} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Drag out the part of the page to keep. Mounted only while cropping. */
function CropTool({
  pageIndex,
  pageHeight,
  rotation,
}: {
  pageIndex: number;
  pageHeight: number;
  rotation: number;
}) {
  const zoom = useEditorStore((s) => s.zoom);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  // Starts from the crop the page has, if any.
  const [rect, setRect] = useState<ScreenRect | null>(() => {
    const crop = useEditorStore.getState().pageOps.find((o) => o.pageIndex === pageIndex)?.crop;
    return crop
      ? {
          x: crop.left,
          y: crop.top,
          width: VIEWER_WIDTH - crop.left - crop.right,
          height: pageHeight - crop.top - crop.bottom,
        }
      : null;
  });
  const valid = rect !== null && rect.width >= MIN_CROP && rect.height >= MIN_CROP;

  const close = () => useViewerStore.setState({ pageTool: null });

  function apply() {
    if (!valid) return;
    useEditorStore.getState().setPageOp(pageIndex, {
      crop: {
        left: rect.x,
        top: rect.y,
        right: VIEWER_WIDTH - rect.x - rect.width,
        bottom: pageHeight - rect.y - rect.height,
      },
    });
    close();
  }

  function pointAt(e: React.PointerEvent) {
    const p = pointerOnPage(e, overlayRef.current!, pageIndex);
    return { x: between(p.x, VIEWER_WIDTH), y: between(p.y, pageHeight) };
  }

  return (
    <>
      <div
        ref={overlayRef}
        className={`crop-overlay${rect ? " has-rect" : ""}`}
        style={{ transform: rotation ? `rotate(${rotation}deg)` : undefined }}
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => {
          e.stopPropagation();
          overlayRef.current?.setPointerCapture(e.pointerId);
          startRef.current = pointAt(e);
          setRect(null);
        }}
        onPointerMove={(e) => {
          const start = startRef.current;
          if (!start) return;
          const p = pointAt(e);
          setRect({
            x: Math.min(start.x, p.x),
            y: Math.min(start.y, p.y),
            width: Math.abs(p.x - start.x),
            height: Math.abs(p.y - start.y),
          });
        }}
        onPointerUp={() => {
          startRef.current = null;
        }}
      >
        {rect && (
          <div
            className="crop-rect"
            style={{
              left: rect.x,
              top: rect.y,
              width: rect.width,
              height: rect.height,
              outlineWidth: 2 / zoom,
            }}
          />
        )}
      </div>
      <PageToolBar
        label="Crop page"
        applyLabel="Crop"
        canApply={valid}
        onApply={apply}
        onCancel={close}
      >
        <span>Drag over the part to keep</span>
      </PageToolBar>
    </>
  );
}

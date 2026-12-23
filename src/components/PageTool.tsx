import { useRef, useState } from "react";
import { useEditorStore } from "../store/useEditorStore";
import { useViewerStore } from "../store/useViewerStore";
import { pointerOnPage } from "../lib/layerPointer";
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
const between = (value: number, max: number) => Math.min(Math.max(0, value), max);

/** Crop or resize, on the page it was started for. Either takes over the page until it
 * is applied or cancelled. */
export function PageTool({ pageIndex, pageHeight, pageWidthPt }: Props) {
  const rotation = useEditorStore(
    (s) => s.pageOps.find((o) => o.pageIndex === pageIndex)?.rotation ?? 0,
  );
  const tool = useViewerStore((s) => (s.pageTool?.page === pageIndex ? s.pageTool.kind : null));
  if (tool === "crop") return <CropTool {...{ pageIndex, pageHeight, rotation }} />;
  if (tool === "size" && pageWidthPt) {
    return <ArtboardTool {...{ pageIndex, pageHeight, rotation, pageWidthPt }} />;
  }
  return null;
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

import { useEffect, useRef, useState } from "react";
import {
  Trash2,
  ScanText,
  RefreshCw,
  GripVertical,
  MessageSquarePlus,
  MessageSquareText,
} from "lucide-react";
import type { PdfEdit } from "../store/useEditorStore";
import { useEditorStore, makeTextEdit, textToRuns } from "../store/useEditorStore";
import { useToastStore } from "../store/useToastStore";
import { holding } from "../lib/documentHold";
import { IMAGE_ACCEPT, imageFileToDataUrl } from "../lib/imageFile";
import { isTextEditRedacted, redactMarks } from "../lib/redactGeometry";
import { isAnnotation, scalePoints } from "../lib/annotations";
import { RectanglePreview, ShapeSvg, StampPreview } from "./AnnotationShape";
import { PageRnd } from "./PageRnd";
import { TextFormatToolbar } from "./TextFormatToolbar";
import { RichTextEditor } from "./RichTextEditor";
import { NoteBubble } from "./NoteBubble";

type SelectionRangeGetter = () => { start: number; end: number } | null;

type Props = {
  edit: PdfEdit;
};

export function EditBox({ edit }: Props) {
  const updateEdit = useEditorStore((s) => s.updateEdit);
  const deleteEdit = useEditorStore((s) => s.deleteEdit);
  const selectEdit = useEditorStore((s) => s.selectEdit);
  const addEdit = useEditorStore((s) => s.addEdit);
  const setOcrBusy = useEditorStore((s) => s.setOcrBusy);
  const setOcrProgress = useEditorStore((s) => s.setOcrProgress);
  const addToast = useToastStore((s) => s.addToast);
  const ocrBusy = useEditorStore((s) => s.ocrBusy);
  const selected = useEditorStore((s) => s.selectedEditId === edit.id);
  const zoom = useEditorStore((s) => s.zoom);
  const rotation = useEditorStore(
    (s) => s.pageOps.find((o) => o.pageIndex === edit.pageIndex)?.rotation ?? 0,
  );
  const redactPreviewSolid = useEditorStore((s) => s.redactPreviewSolid);
  // A text box touched by a redaction mark is blanked on download (only its
  // cover is kept) — flag it so the on-screen preview is honest about that.
  const redactAffected = useEditorStore(
    (s) => edit.type === "text" && isTextEditRedacted(edit, redactMarks(s.edits, edit.pageIndex)),
  );
  // The editor registers a selection-range getter here so the toolbar can apply
  // formatting to just the selected characters.
  const getSelectionRange = useRef<SelectionRangeGetter | null>(null);
  const setPendingFocus = useEditorStore((s) => s.setPendingFocus);
  // A sticky note is its note, so selecting one opens it. Any other mark shows its
  // note when asked, and starts closed the next time it is selected.
  const [noteAsked, setNoteAsked] = useState(false);
  useEffect(() => {
    if (!selected) setNoteAsked(false);
  }, [selected]);

  function openNote() {
    selectEdit(edit.id);
    setNoteAsked(true);
    setPendingFocus({ editId: edit.id, caretOffset: 0 });
  }

  /** Swap the picture of an image edit in place, keeping its box geometry. */
  function swapImage() {
    if (edit.type !== "image") return;
    const input = document.createElement("input");
    input.type = "file";
    input.accept = IMAGE_ACCEPT;
    input.style.display = "none";
    input.onchange = holding("An image is being added", async () => {
      const picked = input.files?.[0];
      input.remove();
      if (!picked) return;
      try {
        const dataUrl = await imageFileToDataUrl(picked);
        updateEdit(edit.id, { dataUrl });
      } catch {
        addToast("Could not decode that image.", "error");
      }
    });
    // Safari/mobile block .click() on a detached input; mount it briefly.
    document.body.appendChild(input);
    input.click();
  }

  const ocrImage = holding("Text is being extracted", async () => {
    if (edit.type !== "image") return;
    setOcrBusy(true);
    setOcrProgress(0);
    try {
      const { recognizeImageDataUrl } = await import("../lib/ocr");
      const items = await recognizeImageDataUrl(
        edit.dataUrl,
        { x: edit.x, y: edit.y, width: edit.width, height: edit.height },
        setOcrProgress,
      );
      for (const it of items) {
        // Lay recognized text over the image without covering it — the user may
        // want to keep the original signature/photo intact.
        addEdit(
          makeTextEdit({
            pageIndex: edit.pageIndex,
            x: it.x,
            y: it.y,
            width: Math.max(it.width + 8, 40),
            height: Math.max(it.height, 16),
            runs: textToRuns(it.str),
            fontSize: it.fontSize,
            fontFamily: it.fontFamily,
          }),
        );
      }
      addToast(items.length ? "Text recognized" : "No text found in this image", "info");
    } catch {
      addToast("Could not recognize text in this image.", "error");
    } finally {
      setOcrBusy(false);
      setOcrProgress(0);
    }
  });

  return (
    <PageRnd
      size={{ width: edit.width, height: edit.height }}
      position={{ x: edit.x, y: edit.y }}
      // The page stage is CSS-scaled by `zoom`; tell Rnd so drag/resize deltas
      // map back to unscaled VIEWER_WIDTH coordinates.
      scale={zoom}
      // Likewise for the page's rotation, which is a CSS transform too.
      data-page-rotation={rotation}
      data-edit-id={edit.id}
      bounds="parent"
      // Don't start a drag from inside any interactive child (editor, toolbar,
      // buttons, comment body), so text selection, typing, and clicks work. The
      // box still drags from its body (non-text types) and from the .drag-handle
      // — which is deliberately NOT cancelled, so it always initiates a move.
      cancel=".rich-text-editor, .text-format-toolbar, .delete, .note-bubble, .note-btn, .comment-pin, .ocr-image-btn"
      onMouseDown={(event) => {
        event.stopPropagation();
        selectEdit(edit.id);
      }}
      onDragStop={(_event, data) => {
        // A plain click also ends a "drag".
        if (data.x === edit.x && data.y === edit.y) return;
        updateEdit(edit.id, { x: data.x, y: data.y });
      }}
      onResizeStop={(_event, _dir, ref, _delta, position) => {
        const width = Number.parseFloat(ref.style.width);
        const height = Number.parseFloat(ref.style.height);
        updateEdit(edit.id, {
          width,
          height,
          x: position.x,
          y: position.y,
          // Strokes and polygons are stored as points relative to the box, so
          // resizing the box must resize them too (the export draws the points).
          ...("points" in edit && edit.points
            ? { points: scalePoints(edit.points, edit, { width, height }) }
            : {}),
        });
      }}
      className={
        (selected ? "edit-box selected" : "edit-box") + (redactAffected ? " redact-affected" : "")
      }
      title={
        redactAffected ? "A redaction mark touches this text: it is removed on download" : undefined
      }
    >
      {edit.type === "text" && (
        <>
          {/* The cover for the original glyphs is rendered by EditableLayer,
              pinned to the original location so it stays put when this box moves. */}
          <RichTextEditor
            edit={edit}
            selected={selected}
            onSelectionRef={(getter) => {
              getSelectionRange.current = getter;
            }}
          />
          {selected && (
            <TextFormatToolbar
              edit={edit}
              getSelectionRange={() => getSelectionRange.current?.() ?? null}
            />
          )}
        </>
      )}

      {edit.type === "image" && (
        <>
          <img src={edit.dataUrl} alt="" draggable={false} />
          {selected && (
            <div className="image-btn-row">
              <button
                type="button"
                className="ocr-image-btn"
                title="Recognize text in this image (OCR)"
                disabled={ocrBusy}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  void ocrImage();
                }}
              >
                <ScanText size={14} aria-hidden="true" /> OCR
              </button>
              <button
                type="button"
                className="ocr-image-btn"
                title="Replace this image"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  swapImage();
                }}
              >
                <RefreshCw size={14} aria-hidden="true" /> Swap
              </button>
            </div>
          )}
        </>
      )}

      {edit.type === "rectangle" && <RectanglePreview edit={edit} />}

      {(edit.type === "line" ||
        edit.type === "arrow" ||
        edit.type === "oval" ||
        edit.type === "polygon" ||
        edit.type === "cloud") && <ShapeSvg edit={edit} />}

      {edit.type === "stamp" && <StampPreview edit={edit} />}

      {edit.type === "redact" && (
        <div
          className={redactPreviewSolid ? "redact-preview solid" : "redact-preview"}
          title="Redaction mark: the content under it is removed when you download"
        />
      )}

      {edit.type === "highlight" && (
        <div className="markup-preview highlight" style={{ background: edit.color }} />
      )}

      {edit.type === "underline" && (
        <div className="markup-preview underline" style={{ borderColor: edit.color }} />
      )}

      {edit.type === "strikeout" && (
        <div
          className="markup-preview strikeout"
          style={{ "--rule": edit.color } as React.CSSProperties}
        />
      )}

      {edit.type === "ink" && (
        <svg
          className="ink-preview"
          viewBox={`0 0 ${edit.width} ${edit.height}`}
          preserveAspectRatio="none"
        >
          <polyline
            points={edit.points.map((p) => `${p.x},${p.y}`).join(" ")}
            fill="none"
            stroke={edit.color}
            strokeWidth={edit.strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}

      {edit.type === "comment" && (
        <button
          type="button"
          className="comment-pin"
          style={{ background: edit.color }}
          title={edit.text || "Comment"}
          aria-label={edit.text ? `Comment: ${edit.text}` : "Comment"}
          aria-expanded={selected}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            if (selected) selectEdit(null);
            else openNote();
          }}
        />
      )}

      {isAnnotation(edit) && edit.type !== "comment" && selected && (
        <button
          type="button"
          className="note-btn"
          title={edit.text ? "Show note" : "Add a note"}
          aria-label={edit.text ? "Show this mark's note" : "Add a note to this mark"}
          aria-expanded={noteAsked}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            if (noteAsked) setNoteAsked(false);
            else openNote();
          }}
        >
          {edit.text ? (
            <MessageSquareText size={14} aria-hidden="true" />
          ) : (
            <MessageSquarePlus size={14} aria-hidden="true" />
          )}
        </button>
      )}

      {isAnnotation(edit) && selected && (edit.type === "comment" || noteAsked) && (
        <NoteBubble
          edit={edit}
          rotation={rotation}
          onClose={() => (edit.type === "comment" ? selectEdit(null) : setNoteAsked(false))}
        />
      )}

      {/* A sticky note is deleted from its bubble. */}
      {selected && edit.type !== "comment" && (
        <button
          type="button"
          className="delete"
          title="Delete"
          aria-label="Delete this edit"
          // Stop pointer/mouse down from reaching react-rnd (drag) or the
          // re-resizable corner handle (resize) underneath, so the click lands.
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            deleteEdit(edit.id);
          }}
        >
          <Trash2 size={14} aria-hidden="true" />
        </button>
      )}

      {/* Visible grab handle: the primary move affordance for text boxes (whose
          body is reserved for editing) and an extra cue for other types. Not in
          the cancel list, so react-rnd starts a drag from it. */}
      <div className="drag-handle" aria-hidden="true" title="Move">
        <GripVertical size={14} />
      </div>
    </PageRnd>
  );
}

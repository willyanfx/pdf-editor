import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { useEditorStore } from "../store/useEditorStore";
import { ANONYMOUS } from "../store/useCommentsUiStore";
import { ANNOTATION_LABEL, NOTE_COLORS, type AnnotationEdit } from "../lib/annotations";
import { relativeTime } from "../lib/commentList";

type Props = {
  edit: AnnotationEdit;
  /** The page's rotation, undone here so the note always reads upright. */
  rotation: number;
  onClose: () => void;
};

/** Room kept for the floating view controls at the foot of the stage. */
const BOTTOM_CLEARANCE = 72;

/**
 * The note attached to a mark, edited right where it sits: type, pick a color,
 * Done (or Esc / ⌘Enter). It keeps one size on screen at every zoom, and opens
 * to whichever side has room.
 */
export function NoteBubble({ edit, rotation, onClose }: Props) {
  const updateEdit = useEditorStore((s) => s.updateEdit);
  const deleteEdit = useEditorStore((s) => s.deleteEdit);
  const zoom = useEditorStore((s) => s.zoom);
  const wantsFocus = useEditorStore((s) => s.pendingFocus?.editId === edit.id);

  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const [side, setSide] = useState({ left: false, up: false });

  // Measured once, as it opens: re-checking while the page scrolls would make it
  // jump sides under the pointer.
  useLayoutEffect(() => {
    const el = bubbleRef.current;
    const stage = el?.closest(".pdf-wrapper");
    if (!el || !stage) return;
    const box = el.getBoundingClientRect();
    const room = stage.getBoundingClientRect();
    setSide({
      left: box.right > room.right - 8 && box.left - box.width > room.left,
      up: box.bottom > room.bottom - BOTTOM_CLEARANCE && box.top - box.height > room.top,
    });
  }, []);

  // Only a note the user just placed or clicked takes the keyboard. One opened
  // from the panel or with N leaves focus where it was.
  useEffect(() => {
    if (!wantsFocus) return;
    const el = textRef.current;
    el?.focus({ preventScroll: true });
    el?.setSelectionRange(el.value.length, el.value.length);
    useEditorStore.getState().setPendingFocus(null);
  }, [wantsFocus]);

  const pin = edit.type === "comment";
  const x = side.left ? "calc(-100% - 16px)" : pin ? "16px" : "0px";
  const y = side.up ? "calc(-100% + 10px)" : pin ? "-10px" : "8px";
  const color = "color" in edit ? edit.color : undefined;

  return (
    <div
      ref={bubbleRef}
      className="note-bubble"
      role="group"
      aria-label={`${ANNOTATION_LABEL[edit.type]} note`}
      style={{
        left: pin ? 10 : 0,
        top: pin ? 10 : "100%",
        transform: `rotate(${-rotation}deg) scale(${1 / zoom}) translate(${x}, ${y})`,
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="note-bubble-head">
        <span>{edit.author || ANONYMOUS}</span>
        <span>{relativeTime(edit.createdAt)}</span>
      </div>
      <textarea
        ref={textRef}
        className="comment-body"
        aria-label="Comment text"
        value={edit.text ?? ""}
        placeholder="Write a note…"
        rows={3}
        onChange={(e) => updateEdit(edit.id, { text: e.target.value, modifiedAt: Date.now() })}
      />
      <div className="note-bubble-foot">
        {color !== undefined && (
          <div className="note-colors" role="radiogroup" aria-label="Color">
            {NOTE_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={color === c.value}
                aria-label={c.name}
                title={c.name}
                style={{ background: c.value }}
                onClick={() => updateEdit(edit.id, { color: c.value, modifiedAt: Date.now() })}
              />
            ))}
          </div>
        )}
        <button
          type="button"
          className="note-delete"
          title="Delete"
          aria-label="Delete this note"
          onClick={() => deleteEdit(edit.id)}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
        <button type="button" className="note-done" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
}

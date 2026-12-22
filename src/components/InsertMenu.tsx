import { useEffect, useRef } from "react";
import { FilePlus2, ImagePlus, FileText, FileCode, Plus } from "lucide-react";
import { useEditorStore } from "../store/useEditorStore";
import { useToastStore } from "../store/useToastStore";
import { IMAGE_ACCEPT } from "../lib/imageFile";
import { insertFiles } from "../lib/openFiles";
import { pickFiles } from "../lib/pickFiles";

type Props = {
  /** 0-based insertion slot in pageOrder (0 = before first, pageOrder.length = after last). */
  position: number;
  onClose: () => void;
};

/**
 * Small popover menu rendered near an insert gap in the PagePanel.
 * Each option adds its pages at `position`.
 */
export function InsertMenu({ position, onClose }: Props) {
  const menuRef = useRef<HTMLDivElement>(null);

  // Close on outside click.
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [onClose]);

  // Close on Escape.
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        // Handled: the app-level Escape (leave tool / deselect) must not also fire.
        e.preventDefault();
        onClose();
      }
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose]);

  // Move focus to the first menu item on mount.
  useEffect(() => {
    const first = menuRef.current?.querySelector<HTMLButtonElement>("button");
    first?.focus();
  }, []);

  /** Pick files of one kind and add them as pages in this gap. */
  function pick(accept: string) {
    void pickFiles(accept, true).then((files) => {
      onClose();
      if (files.length) void insertFiles(files, position);
    });
  }

  function insertBlank() {
    onClose();
    void useEditorStore
      .getState()
      .insertPages([{ kind: "blank", size: "letter" }], position)
      .then((created) => {
        if (created) useToastStore.getState().addToast("Blank page added", "success");
      });
  }

  return (
    <div
      ref={menuRef}
      className="insert-menu"
      role="menu"
      aria-label="Insert pages"
      /* Trap Tab within the menu. */
      onKeyDown={(e) => {
        if (e.key !== "Tab") return;
        const items = Array.from(
          menuRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [],
        );
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }}
    >
      <button
        type="button"
        role="menuitem"
        className="insert-menu-item"
        onClick={() => pick("application/pdf,.pdf")}
      >
        <FilePlus2 size={14} aria-hidden="true" />
        PDF…
      </button>
      <button
        type="button"
        role="menuitem"
        className="insert-menu-item"
        onClick={() => pick(IMAGE_ACCEPT)}
      >
        <ImagePlus size={14} aria-hidden="true" />
        Image…
      </button>
      <button
        type="button"
        role="menuitem"
        className="insert-menu-item"
        onClick={() => pick(".docx,.xlsx,.xls,.csv")}
      >
        <FileText size={14} aria-hidden="true" />
        Word / Excel…
      </button>
      <button
        type="button"
        role="menuitem"
        className="insert-menu-item"
        onClick={() => pick(".html,.htm,text/html")}
      >
        <FileCode size={14} aria-hidden="true" />
        HTML…
      </button>
      <button type="button" role="menuitem" className="insert-menu-item" onClick={insertBlank}>
        <Plus size={14} aria-hidden="true" />
        Blank page
      </button>
    </div>
  );
}

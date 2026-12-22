import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, FileText, GripVertical, ImageIcon, Plus, X } from "lucide-react";
import { useEditorStore } from "../store/useEditorStore";
import { useExportToolsUi } from "../store/useExportToolsUi";
import { isImageFile } from "../lib/imageFile";
import { combineAround, combineAsNew, OPENABLE_ACCEPT, usableFiles } from "../lib/openFiles";
import { pickFiles } from "../lib/pickFiles";
import { DialogShell } from "./ToolDialogShell";

/** `file: null` stands for the open document, which keeps its edits. */
type Item = { id: string; file: File | null };

const newItem = (file: File | null): Item => ({ id: crypto.randomUUID(), file });

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Combine PDFs, images and Office files into one document, in a chosen order. */
export function CombineDialog() {
  const open = useExportToolsUi((s) => s.dialog === "combine");
  // Mounted per opening, so each one starts from a fresh list.
  return open ? <CombineList /> : null;
}

function CombineList() {
  const current = useEditorStore((s) => s.file);
  const [items, setItems] = useState<Item[]>(() => (current ? [newItem(null)] : []));
  const [busy, setBusy] = useState(false);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const submitRef = useRef<HTMLButtonElement | null>(null);

  // Combining disables the button, which drops focus out of the dialog. Give it
  // back when the dialog stays open (a file failed, or the user kept the document).
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy) submitRef.current?.focus();
    wasBusy.current = busy;
  }, [busy]);

  function add(files: Iterable<File>) {
    const added = usableFiles(files).map(newItem);
    setItems((list) => [...list, ...added]);
  }

  function move(from: number, to: number) {
    setItems((list) => {
      if (to < 0 || to >= list.length || from === to) return list;
      const next = [...list];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });
  }

  async function combine() {
    const at = items.findIndex((i) => i.file === null);
    const files = (list: Item[]) => list.flatMap((i) => (i.file ? [i.file] : []));
    setBusy(true);
    try {
      const done =
        at >= 0
          ? await combineAround(files(items.slice(0, at)), files(items.slice(at + 1)))
          : await combineAsNew(files(items));
      if (done) useExportToolsUi.getState().close();
    } finally {
      setBusy(false);
    }
  }

  return (
    // Around the backdrop too: a drop that just misses the dialog is meant for it.
    <div
      className="combine"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        // Taken here, so the window's own drop handler leaves it alone.
        e.preventDefault();
        if (!busy && e.dataTransfer.files.length) add(e.dataTransfer.files);
      }}
    >
      <DialogShell title="Combine files" busy={busy}>
        {items.length > 0 && (
          <ol className="combine-list" aria-label="Files, in order">
            {items.map((item, i) => {
              const name = item.file?.name ?? current?.name ?? "Open document";
              return (
                <li
                  key={item.id}
                  className={"combine-item" + (dragFrom === i ? " dragging" : "")}
                  draggable={!busy}
                  onDragStart={() => setDragFrom(i)}
                  onDragEnd={() => setDragFrom(null)}
                  onDragEnter={() => {
                    if (dragFrom === null || dragFrom === i) return;
                    move(dragFrom, i);
                    setDragFrom(i);
                  }}
                >
                  <GripVertical size={14} className="combine-grip" aria-hidden="true" />
                  {item.file && isImageFile(item.file) ? (
                    <ImageIcon size={16} aria-hidden="true" />
                  ) : (
                    <FileText size={16} aria-hidden="true" />
                  )}
                  <span className="combine-name" title={name}>
                    {name}
                  </span>
                  <span className="combine-detail">
                    {item.file ? formatSize(item.file.size) : "This document"}
                  </span>
                  <button
                    type="button"
                    title="Move up"
                    aria-label={`Move ${name} up`}
                    disabled={busy || i === 0}
                    onClick={() => move(i, i - 1)}
                  >
                    <ArrowUp size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title="Move down"
                    aria-label={`Move ${name} down`}
                    disabled={busy || i === items.length - 1}
                    onClick={() => move(i, i + 1)}
                  >
                    <ArrowDown size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title="Remove from list"
                    aria-label={`Remove ${name} from the list`}
                    disabled={busy}
                    onClick={() => setItems((list) => list.filter((x) => x.id !== item.id))}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ol>
        )}
        <button
          type="button"
          className="combine-add"
          disabled={busy}
          onClick={() => void pickFiles(OPENABLE_ACCEPT, true).then(add)}
        >
          <Plus size={16} aria-hidden="true" />
          Add files, or drop them here
          <small>PDF, Word, Excel, HTML or images</small>
        </button>
        <div className="sig-actions">
          <button
            type="button"
            className="sig-cancel"
            disabled={busy}
            onClick={() => useExportToolsUi.getState().close()}
          >
            Cancel
          </button>
          <button
            type="button"
            className="sig-insert"
            ref={submitRef}
            disabled={busy || items.length < 2}
            onClick={() => void combine()}
          >
            {busy
              ? "Combining…"
              : items.length < 2
                ? "Combine files"
                : `Combine ${items.length} files`}
          </button>
        </div>
      </DialogShell>
    </div>
  );
}

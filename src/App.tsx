import { useEffect, useRef, useState } from "react";
import { TopBar } from "./components/TopBar";
import type { DownloadState } from "./components/DownloadButton";
import { SettingsDialog } from "./components/SettingsDialog";
import { ToolRail } from "./components/ToolRail";
import { ToolRow } from "./components/ToolRow";
import { PdfViewer } from "./components/PdfViewer";
import { BottomBar } from "./components/BottomBar";
import { Toaster } from "./components/Toaster";
import { CommandPalette } from "./components/CommandPalette";
import { SignatureModal } from "./components/SignatureModal";
import { SplitDialog } from "./components/SplitDialog";
import { CompareDialog } from "./components/CompareDialog";
import { MetadataModal } from "./components/MetadataModal";
import { UrlDialog } from "./components/UrlDialog";
import { CompressDialog } from "./components/CompressDialog";
import { ExportToolsDialogs } from "./components/ExportToolsDialogs";
import { ProtectDialog } from "./components/ProtectDialog";
import { PageStampsDialogs } from "./components/PageStampsDialogs";
import { PasswordModal } from "./components/PasswordModal";
import { PageSizeDialog } from "./components/PageSizeDialog";
import { ExtractPagesDialog, ReplacePagesDialog } from "./components/PageSelectionDialogs";
import { FindBar } from "./components/FindBar";
import { ChoiceDialog } from "./components/ChoiceDialog";
import { CombineDialog } from "./components/CombineDialog";
import { RecoveryBanner } from "./components/RecoveryBanner";
import { FullscreenHint } from "./components/FullscreenHint";
import { useViewerStore } from "./store/useViewerStore";
import { watchFullscreen } from "./lib/fullscreen";
import { useEditorStore } from "./store/useEditorStore";
import { RedactSearchDialog } from "./components/RedactSearchDialog";
import { RedactConfirmDialog } from "./components/RedactConfirmDialog";
import { dropFiles } from "./lib/openFiles";
import { pointOnPage, type PagePoint } from "./lib/imagePlacement";
import { checkForRecovery, startAutosave } from "./lib/autosave";
import { shortcutFor, type ShortcutContext } from "./lib/shortcuts";
import { hasUnsavedTabs } from "./lib/tabs";
import { useEditorActions } from "./hooks/useEditorActions";
import { useBookmarksUiStore } from "./store/useBookmarksUiStore";

/** Shortcuts that keep going while their key is held down. */
const REPEATABLE = new Set(["undo", "redo", "zoom-in", "zoom-out", "note-next", "note-previous"]);

/** Where on a page a drop landed, or null when it wasn't on one. */
function pagePointOf(e: React.DragEvent): PagePoint | null {
  const shell = (e.target as Element).closest<HTMLElement>(".page-shell");
  if (!shell) return null;
  const pageIndex = Number(shell.dataset.pageIndex);
  const op = useEditorStore.getState().pageOps.find((o) => o.pageIndex === pageIndex);
  return {
    pageIndex,
    ...pointOnPage(shell.getBoundingClientRect(), e.clientX, e.clientY, op?.rotation ?? 0),
  };
}

export default function App() {
  // Whole-window drag-and-drop (lib/openFiles.ts dropFiles decides what a drop
  // does). A depth counter keeps the overlay from flickering as the cursor crosses
  // nested child elements.
  const [isDragging, setIsDragging] = useState(false);
  const dragDepth = useRef(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [pagesOpen, setPagesOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findFocus, setFindFocus] = useState(0);
  const fullscreen = useViewerStore((s) => s.fullscreen);
  const hasDocument = useEditorStore((s) => s.file !== null);

  function hasFiles(e: React.DragEvent) {
    return Array.from(e.dataTransfer.types).includes("Files");
  }

  function openFind() {
    setFindOpen(true);
    setFindFocus((n) => n + 1);
  }

  const actions = useEditorActions();
  const [downloadState, setDownloadState] = useState<DownloadState>("idle");

  /** The Download button and its shortcut. */
  function download() {
    if (downloadState === "exporting") return;
    void actions.downloadPdf({
      onStart: () => setDownloadState("exporting"),
      onSuccess: () => {
        setDownloadState("done");
        setTimeout(() => setDownloadState("idle"), 1500);
      },
      onError: () => setDownloadState("idle"),
    });
  }

  const shortcutContext: ShortcutContext = {
    actions,
    download,
    togglePalette: () => setPaletteOpen((open) => !open),
    toggleFind: () => setFindOpen((open) => !open),
  };
  // Read through a ref so the listener below is attached once.
  const shortcutContextRef = useRef(shortcutContext);
  shortcutContextRef.current = shortcutContext;

  // Global keyboard handling: the table in lib/shortcuts.ts, then Escape and the
  // Adobe-style nudge/delete for the selected edit.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === "TEXTAREA" ||
          target.tagName === "INPUT" ||
          // Form dropdowns/list boxes use type-ahead and arrow keys.
          target.tagName === "SELECT" ||
          target.isContentEditable);
      const store = useEditorStore.getState();

      const shortcut = shortcutFor(e, { typing, hasDocument: store.file !== null });
      // An open dialog has the keyboard to itself, so nothing changes behind it.
      const dialog = document.querySelector('[aria-modal="true"]');
      if (dialog) {
        const closesPalette = shortcut?.id === "palette" && dialog.classList.contains("palette");
        // Keep the browser's own Save and Open away even when ours can't run.
        if (closesPalette || shortcut?.group === "File") e.preventDefault();
        if (closesPalette) shortcut.run?.(shortcutContextRef.current);
        return;
      }
      if (shortcut) {
        e.preventDefault();
        // A held key repeats; only zooming, undoing and stepping should.
        if (!e.repeat || REPEATABLE.has(shortcut.id)) shortcut.run?.(shortcutContextRef.current);
        return;
      }

      // The rest must not hijack keystrokes inside text fields (the page-jump
      // input, find box, comment textareas, rich-text editor).
      if (typing) return;

      // Escape steps back: deselect the selected edit, else leave the active tool.
      // Deferred so overlays that own Escape (a polygon in progress, popovers,
      // dialogs) handle it first and mark it handled with preventDefault.
      if (e.key === "Escape" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        setTimeout(() => {
          if (e.defaultPrevented) return;
          const s = useEditorStore.getState();
          if (s.selectedEditId) s.selectEdit(null);
          else if (s.mode !== "select") s.setMode("select");
        });
        return;
      }

      // Nudge / delete the selected edit.
      const { selectedEditId, edits, updateEdit, deleteEdit } = store;
      if (!selectedEditId) return;
      const edit = edits.find((ed) => ed.id === selectedEditId);
      if (!edit) return;

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteEdit(selectedEditId);
        return;
      }

      const step = e.shiftKey ? 10 : 1;
      if (e.key === "ArrowLeft") updateEdit(selectedEditId, { x: edit.x - step });
      else if (e.key === "ArrowRight") updateEdit(selectedEditId, { x: edit.x + step });
      else if (e.key === "ArrowUp") updateEdit(selectedEditId, { y: edit.y - step });
      else if (e.key === "ArrowDown") updateEdit(selectedEditId, { y: edit.y + step });
      else return;
      e.preventDefault();
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Autosave to IndexedDB while the document is dirty, and offer to recover last
  // session's unsaved work if the tab was closed or crashed.
  useEffect(() => {
    void checkForRecovery();
    return startAutosave();
  }, []);

  // Keep the full-screen flag in step with the browser (Esc and F11 included).
  useEffect(() => watchFullscreen(), []);

  // Bookmark actions (⌘B, the command palette) ask for the sidebar to open.
  useEffect(
    () =>
      useBookmarksUiStore.subscribe((s, prev) => {
        if (s.openRequest !== prev.openRequest) setPagesOpen(true);
      }),
    [],
  );

  // Warn before leaving if a document in any tab has changed since it was opened
  // or last downloaded (autosave is a safety net, not a substitute for exporting).
  useEffect(() => {
    function onBeforeUnload(e: BeforeUnloadEvent) {
      if (hasUnsavedTabs()) {
        e.preventDefault();
        // Legacy requirement for some browsers to show the prompt.
        e.returnValue = "";
      }
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  return (
    <main
      className={`app${fullscreen ? " is-fullscreen" : ""}${hasDocument ? "" : " no-document"}`}
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepth.current += 1;
        setIsDragging(true);
      }}
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
      }}
      onDragLeave={(e) => {
        if (!hasFiles(e)) return;
        dragDepth.current -= 1;
        if (dragDepth.current <= 0) {
          dragDepth.current = 0;
          setIsDragging(false);
        }
      }}
      onDrop={(e) => {
        // The Pages panel and the Combine dialog take their own drops.
        const taken = e.defaultPrevented;
        e.preventDefault();
        dragDepth.current = 0;
        setIsDragging(false);
        if (!taken) void dropFiles(e.dataTransfer.files, pagePointOf(e));
      }}
    >
      <TopBar
        downloadState={downloadState}
        onDownload={download}
        onOpenPalette={() => setPaletteOpen(true)}
      />
      {hasDocument && (
        <>
          <ToolRail />
          <ToolRow
            onFind={openFind}
            sidebarOpen={pagesOpen}
            onToggleSidebar={() => setPagesOpen((v) => !v)}
          />
        </>
      )}
      <PdfViewer pagePanelOpen={pagesOpen} />
      <BottomBar />

      <Toaster />
      <SignatureModal />
      <SplitDialog />
      <CompareDialog />
      <MetadataModal />
      <UrlDialog />
      <CompressDialog />
      <ExportToolsDialogs />
      <ProtectDialog />
      <PageStampsDialogs />
      <PasswordModal />
      <CombineDialog />
      <ChoiceDialog />
      <RecoveryBanner />
      {fullscreen && <FullscreenHint />}
      <ExtractPagesDialog />
      <ReplacePagesDialog />
      <PageSizeDialog />
      <RedactSearchDialog />
      <RedactConfirmDialog />
      <SettingsDialog />

      {findOpen && <FindBar onClose={() => setFindOpen(false)} focusRequest={findFocus} />}
      {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} onFind={openFind} />}

      {isDragging && (
        <div className={hasDocument ? "drop-overlay over-document" : "drop-overlay"}>
          <div className="drop-overlay-card">
            {hasDocument
              ? "Drop images on a page to place them, or files in the Pages panel to add pages there"
              : "Drop files to open them. Several images become one document."}
          </div>
        </div>
      )}
    </main>
  );
}

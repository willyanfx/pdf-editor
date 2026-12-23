import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  FilePlus2,
  Link2,
  MousePointer2,
  TextCursor,
  TextSearch,
  Undo2,
  Redo2,
  Crop,
  ScanLine,
  Type,
  ImagePlus,
  Square,
  ScanText,
  ScanSearch,
  FileText,
  Download,
  Highlighter,
  Underline,
  MessageSquare,
  LineSquiggle,
  Strikethrough,
  MessagesSquare,
  Minus,
  MoveUpRight,
  Circle,
  Pentagon,
  Cloud,
  FileUp,
  FileDown,
  MessageSquareDashed,
  Signature,
  Combine,
  Scissors,
  Diff,
  Minimize2,
  ImageDown,
  Images,
  ShieldCheck,
  Lock,
  Printer,
  Accessibility,
  Archive,
  Table2,
  Info,
  RotateCw,
  Scaling,
  Trash2,
  MoveHorizontal,
  Maximize,
  FilePlus,
  Bookmark,
  BookmarkPlus,
  CheckSquare,
  Copy,
  RotateCcw,
  FileOutput,
  Replace,
  PanelTop,
  Hash,
  Fingerprint,
  Droplets,
  Stamp,
  Eraser,
  SearchCheck,
  SquareDashed,
  Hand,
  Columns2,
  BookOpen,
  Moon,
  Paperclip,
  Layers,
  ArrowLeft,
  ArrowRight,
  Keyboard,
  Settings,
  Wrench,
  X,
} from "lucide-react";
import { Redact } from "./icons";
import { openBlank } from "../lib/openFiles";
import { searchCommands } from "../lib/paletteSearch";
import { useEditorStore } from "../store/useEditorStore";
import { useEditorActions } from "../hooks/useEditorActions";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { useCommentsUiStore } from "../store/useCommentsUiStore";
import { STAMP_PRESETS, isAnnotation } from "../lib/annotations";
import { useViewerStore } from "../store/useViewerStore";
import { toggleFullscreen } from "../lib/fullscreen";
import { shortcutLabel } from "../lib/shortcuts";
import { stepComment } from "../lib/commentActions";
import { closeOtherTabs, closeTab, stepTab } from "../lib/tabs";
import { useSettingsUi } from "../store/useSettingsUi";
import { useTabsStore } from "../store/useTabsStore";
import { showAttachments, showLayers } from "../lib/sidebarActions";

type Props = {
  onClose: () => void;
  onFind: () => void;
};

type PaletteAction = {
  id: string;
  group: "File" | "Mode" | "Add" | "Annotate" | "Redact" | "Pages" | "View" | "Export" | "App";
  label: string;
  icon: ReactNode;
  shortcut?: string;
  disabled?: boolean;
  run: () => void;
};

const GROUP_ORDER: PaletteAction["group"][] = [
  "File",
  "Mode",
  "Add",
  "Annotate",
  "Redact",
  "Pages",
  "View",
  "Export",
  "App",
];

/** In-house command palette (no cmdk dependency). Opened with ⌘K from App. */
export function CommandPalette({ onClose, onFind }: Props) {
  const file = useEditorStore((s) => s.file);
  const canUndo = useEditorStore((s) => s._past.length > 0);
  const canRedo = useEditorStore((s) => s._future.length > 0);
  const ocrBusy = useEditorStore((s) => s.ocrBusy);
  const hasHeaderFooter = useEditorStore((s) => !!s.pageStamps.headerFooter);
  const hasWatermark = useEditorStore((s) => !!s.pageStamps.watermark);
  const hasForm = useEditorStore((s) => (s.formFields?.length ?? 0) > 0);
  const hasComments = useEditorStore((s) => s.edits.some(isAnnotation));
  const hasAttachments = useViewerStore((s) => s.attachments.length > 0);
  const hasLayers = useViewerStore((s) => s.layers !== null);
  const twoPage = useViewerStore((s) => s.pageLayout === "two");
  const tabCount = useTabsStore((s) => s.tabs.length);
  const actions = useEditorActions();

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const trapRef = useFocusTrap<HTMLDivElement>(true, onClose);

  const noFile = !file;

  // Run an action then close. Defined once so every item shares the behavior.
  function runAndClose(fn: () => void) {
    fn();
    onClose();
  }

  const allActions = useMemo<PaletteAction[]>(
    () => [
      {
        id: "open",
        group: "File",
        label: "Open files…",
        icon: <FilePlus2 size={16} />,
        shortcut: shortcutLabel("open"),
        run: () => runAndClose(actions.pickPdf),
      },
      {
        id: "new-blank",
        group: "File",
        label: "New blank PDF",
        icon: <FilePlus size={16} />,
        run: () => runAndClose(() => void openBlank()),
      },
      {
        id: "open-url",
        group: "File",
        label: "Open from a link (URL)…",
        icon: <Link2 size={16} />,
        run: () => runAndClose(actions.openUrlDialog),
      },
      {
        id: "tab-next",
        group: "File",
        label: "Next tab",
        icon: <ArrowRight size={16} />,
        shortcut: shortcutLabel("tab-next"),
        disabled: tabCount < 2,
        run: () => runAndClose(() => stepTab(1)),
      },
      {
        id: "tab-close",
        group: "File",
        label: "Close this file",
        icon: <X size={16} />,
        shortcut: shortcutLabel("tab-close"),
        disabled: noFile,
        run: () => runAndClose(() => void closeTab()),
      },
      {
        id: "tab-close-others",
        group: "File",
        label: "Close other tabs",
        icon: <X size={16} />,
        disabled: tabCount < 2,
        run: () => runAndClose(() => void closeOtherTabs()),
      },
      {
        id: "merge",
        group: "File",
        label: "Combine / merge files…",
        icon: <Combine size={16} />,
        run: () => runAndClose(actions.openCombine),
      },
      {
        id: "split",
        group: "File",
        label: "Split PDF…",
        icon: <Scissors size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.openSplit),
      },
      {
        id: "compare",
        group: "File",
        label: "Compare PDFs…",
        icon: <Diff size={16} />,
        run: () => runAndClose(actions.openCompare),
      },
      {
        id: "metadata",
        group: "File",
        label: "Document properties…",
        icon: <Info size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.openMetadata),
      },
      {
        id: "mode-select",
        group: "Mode",
        label: "Select",
        icon: <MousePointer2 size={16} />,
        shortcut: "V",
        disabled: noFile,
        run: () => runAndClose(() => actions.setMode("select")),
      },
      {
        id: "mode-hand",
        group: "Mode",
        label: "Hand Tool (drag to pan)",
        icon: <Hand size={16} />,
        shortcut: "Space",
        disabled: noFile,
        run: () => runAndClose(() => actions.setMode("hand")),
      },
      {
        id: "mode-edit",
        group: "Mode",
        label: "Edit Text",
        icon: <TextCursor size={16} />,
        shortcut: "E",
        disabled: noFile,
        run: () => runAndClose(() => actions.setMode("editText")),
      },
      {
        id: "find",
        group: "Mode",
        label: "Find and replace text",
        icon: <TextSearch size={16} />,
        shortcut: shortcutLabel("find"),
        disabled: noFile,
        run: () => runAndClose(onFind),
      },
      {
        id: "undo",
        group: "Mode",
        label: "Undo",
        icon: <Undo2 size={16} />,
        shortcut: shortcutLabel("undo"),
        disabled: !canUndo,
        run: () => runAndClose(() => useEditorStore.getState().undo()),
      },
      {
        id: "redo",
        group: "Mode",
        label: "Redo",
        icon: <Redo2 size={16} />,
        shortcut: shortcutLabel("redo"),
        disabled: !canRedo,
        run: () => runAndClose(() => useEditorStore.getState().redo()),
      },
      {
        id: "mode-ocr",
        group: "Mode",
        label: "Scan part of a page to text (OCR)",
        icon: <ScanLine size={16} />,
        disabled: noFile || ocrBusy,
        run: () => runAndClose(() => actions.setMode("ocr")),
      },
      {
        id: "add-text",
        group: "Add",
        label: "Add Text",
        icon: <Type size={16} />,
        shortcut: "T",
        disabled: noFile,
        run: () => runAndClose(() => actions.setMode("addText")),
      },
      {
        id: "add-image",
        group: "Add",
        label: "Add image",
        icon: <ImagePlus size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.pickImage),
      },
      {
        id: "add-signature",
        group: "Add",
        label: "Sign (draw / type)…",
        icon: <Signature size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.openSignature),
      },
      {
        id: "find-signature-zones",
        group: "Add",
        label: "Find signature spots",
        icon: <Signature size={16} />,
        disabled: noFile,
        run: () => runAndClose(() => actions.setMode("signZones")),
      },
      {
        id: "ann-highlight",
        group: "Annotate",
        label: "Highlight",
        icon: <Highlighter size={16} />,
        shortcut: "H",
        disabled: noFile,
        run: () => runAndClose(() => actions.setMode("highlight")),
      },
      {
        id: "ann-underline",
        group: "Annotate",
        label: "Underline",
        icon: <Underline size={16} />,
        shortcut: "U",
        disabled: noFile,
        run: () => runAndClose(() => actions.setMode("underline")),
      },
      {
        id: "ann-comment",
        group: "Annotate",
        label: "Add note (comment)",
        icon: <MessageSquare size={16} />,
        shortcut: "C",
        disabled: noFile,
        run: () => runAndClose(() => actions.setMode("comment")),
      },
      {
        id: "ann-strikeout",
        group: "Annotate",
        label: "Strikeout",
        icon: <Strikethrough size={16} />,
        shortcut: "S",
        disabled: noFile,
        run: () => runAndClose(() => actions.setMode("strikeout")),
      },
      ...(
        [
          ["line", "Line", <Minus size={16} key="l" />],
          ["arrow", "Arrow", <MoveUpRight size={16} key="a" />],
          ["rectangle", "Rectangle", <Square size={16} key="r" />],
          ["oval", "Oval", <Circle size={16} key="o" />],
          ["polygon", "Polygon", <Pentagon size={16} key="p" />],
          ["cloud", "Cloud", <Cloud size={16} key="c" />],
        ] as const
      ).map(
        ([mode, label, icon]): PaletteAction => ({
          id: `ann-${mode}`,
          group: "Annotate",
          label: `Draw ${label.toLowerCase()}`,
          icon,
          disabled: noFile,
          run: () => runAndClose(() => actions.setMode(mode)),
        }),
      ),
      ...STAMP_PRESETS.map(
        (p): PaletteAction => ({
          id: `ann-stamp-${p.id}`,
          group: "Annotate",
          label: `Stamp: ${p.label.charAt(0)}${p.label.slice(1).toLowerCase()}`,
          icon: <Stamp size={16} />,
          disabled: noFile,
          run: () =>
            runAndClose(() => {
              useCommentsUiStore.getState().setStampId(p.id);
              actions.setMode("stamp");
            }),
        }),
      ),
      {
        id: "ann-next",
        group: "Annotate",
        label: "Next note or mark",
        icon: <ArrowRight size={16} />,
        shortcut: shortcutLabel("note-next"),
        disabled: noFile || !hasComments,
        run: () => runAndClose(() => stepComment(1)),
      },
      {
        id: "ann-previous",
        group: "Annotate",
        label: "Previous note or mark",
        icon: <ArrowLeft size={16} />,
        shortcut: shortcutLabel("note-previous"),
        disabled: noFile || !hasComments,
        run: () => runAndClose(() => stepComment(-1)),
      },
      {
        id: "ann-panel",
        group: "Annotate",
        label: "Show comments panel",
        icon: <MessagesSquare size={16} />,
        disabled: noFile,
        run: () => runAndClose(() => actions.showComments()),
      },
      {
        id: "ann-import-xfdf",
        group: "Annotate",
        label: "Import comments (XFDF)…",
        icon: <FileUp size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.importXfdf),
      },
      {
        id: "ann-export-xfdf",
        group: "Annotate",
        label: "Export comments (XFDF)",
        icon: <FileDown size={16} />,
        disabled: noFile || !hasComments,
        run: () => runAndClose(() => void actions.exportXfdf()),
      },
      {
        id: "ann-ink",
        group: "Annotate",
        label: "Draw (freehand)",
        icon: <LineSquiggle size={16} />,
        shortcut: "D",
        disabled: noFile,
        run: () => runAndClose(() => actions.setMode("ink")),
      },
      {
        id: "redact-mark",
        group: "Redact",
        label: "Redact: mark text or an area",
        icon: <Redact size={16} />,
        shortcut: "R",
        disabled: noFile,
        run: () => runAndClose(() => actions.setMode("redact")),
      },
      {
        id: "redact-search",
        group: "Redact",
        label: "Search & redact…",
        icon: <SearchCheck size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.openRedactSearch),
      },
      {
        id: "redact-preview",
        group: "Redact",
        label: "Redact: toggle solid-black preview",
        icon: <SquareDashed size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.toggleRedactPreview),
      },
      {
        id: "page-add",
        group: "Pages",
        label: "Add pages from files…",
        icon: <FilePlus size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.addPages),
      },
      {
        id: "page-rotate",
        group: "Pages",
        label: "Rotate this page right",
        icon: <RotateCw size={16} />,
        disabled: noFile,
        run: () => runAndClose(() => actions.rotatePage(90)),
      },
      {
        id: "page-rotate-left",
        group: "Pages",
        label: "Rotate this page left",
        icon: <RotateCcw size={16} />,
        disabled: noFile,
        run: () => runAndClose(() => actions.rotatePage(-90)),
      },
      {
        id: "page-crop",
        group: "Pages",
        label: "Crop this page",
        icon: <Crop size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.startCrop),
      },
      {
        id: "page-size",
        group: "Pages",
        label: "Resize page by dragging its edges",
        icon: <Scaling size={16} />,
        disabled: noFile,
        run: () => runAndClose(() => actions.startPageResize()),
      },
      {
        id: "page-size-dialog",
        group: "Pages",
        label: "Page size: scale contents or resize several pages…",
        icon: <Scaling size={16} />,
        disabled: noFile,
        run: () => runAndClose(() => actions.openPageSize()),
      },
      {
        id: "page-delete",
        group: "Pages",
        label: "Delete this page",
        icon: <Trash2 size={16} />,
        disabled: noFile,
        run: () => runAndClose(() => actions.deletePage()),
      },
      {
        id: "bookmark-add",
        group: "Pages",
        label: "Bookmark This Page",
        icon: <BookmarkPlus size={16} />,
        shortcut: shortcutLabel("bookmark"),
        disabled: noFile,
        run: () => runAndClose(() => void actions.addBookmark()),
      },
      {
        id: "bookmark-show",
        group: "Pages",
        label: "Show Bookmarks",
        icon: <Bookmark size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.showBookmarks),
      },
      {
        id: "pages-select-all",
        group: "Pages",
        label: "Select all pages",
        icon: <CheckSquare size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.selectAllPages),
      },
      {
        id: "pages-duplicate",
        group: "Pages",
        label: "Duplicate selected pages",
        icon: <Copy size={16} />,
        disabled: noFile,
        run: () => runAndClose(() => void actions.duplicateSelectedPages()),
      },
      {
        id: "pages-rotate-left",
        group: "Pages",
        label: "Rotate selected pages left",
        icon: <RotateCcw size={16} />,
        disabled: noFile,
        run: () => runAndClose(() => actions.rotateSelectedPages(-90)),
      },
      {
        id: "pages-rotate-right",
        group: "Pages",
        label: "Rotate selected pages right",
        icon: <RotateCw size={16} />,
        disabled: noFile,
        run: () => runAndClose(() => actions.rotateSelectedPages(90)),
      },
      {
        id: "pages-blank-after",
        group: "Pages",
        label: "Insert blank page after selection",
        icon: <FilePlus size={16} />,
        disabled: noFile,
        run: () => runAndClose(() => void actions.insertBlankAfterSelection()),
      },
      {
        id: "pages-extract",
        group: "Pages",
        label: "Extract selected pages…",
        icon: <FileOutput size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.openExtractDialog),
      },
      {
        id: "pages-replace",
        group: "Pages",
        label: "Replace selected pages…",
        icon: <Replace size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.openReplaceDialog),
      },
      {
        id: "pages-delete",
        group: "Pages",
        label: "Delete selected pages",
        icon: <Trash2 size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.deleteSelectedPages),
      },
      {
        id: "stamp-header-footer",
        group: "Pages",
        label: "Header & footer…",
        icon: <PanelTop size={16} />,
        disabled: noFile,
        run: () => runAndClose(() => actions.openHeaderFooter()),
      },
      {
        id: "stamp-page-numbers",
        group: "Pages",
        label: "Add page numbers…",
        icon: <Hash size={16} />,
        disabled: noFile,
        run: () => runAndClose(() => actions.openHeaderFooter("page-of")),
      },
      {
        id: "stamp-bates",
        group: "Pages",
        label: "Bates numbering…",
        icon: <Fingerprint size={16} />,
        disabled: noFile,
        run: () => runAndClose(() => actions.openHeaderFooter("bates")),
      },
      {
        id: "stamp-watermark",
        group: "Pages",
        label: "Watermark…",
        icon: <Droplets size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.openWatermark),
      },
      {
        id: "stamp-remove-header-footer",
        group: "Pages",
        label: "Remove header & footer",
        icon: <Eraser size={16} />,
        disabled: noFile || !hasHeaderFooter,
        run: () => runAndClose(() => useEditorStore.getState().setHeaderFooter(null)),
      },
      {
        id: "stamp-remove-watermark",
        group: "Pages",
        label: "Remove watermark",
        icon: <Eraser size={16} />,
        disabled: noFile || !hasWatermark,
        run: () => runAndClose(() => useEditorStore.getState().setWatermark(null)),
      },
      {
        id: "fit-width",
        group: "View",
        label: "Zoom: Fit Width",
        icon: <MoveHorizontal size={16} />,
        shortcut: "W",
        disabled: noFile,
        run: () => runAndClose(() => useEditorStore.getState().setZoomPreset("fit-width")),
      },
      {
        id: "fit-page",
        group: "View",
        label: "Zoom: Fit Page",
        icon: <Maximize size={16} />,
        shortcut: "P",
        disabled: noFile,
        run: () => runAndClose(() => useEditorStore.getState().setZoomPreset("fit-page")),
      },
      {
        id: "zoom-reset",
        group: "View",
        label: "Zoom: Reset to 100%",
        icon: <Maximize size={16} />,
        shortcut: shortcutLabel("zoom-reset"),
        disabled: noFile,
        run: () => runAndClose(() => useEditorStore.getState().resetZoom()),
      },
      {
        id: "view-two-page",
        group: "View",
        label: "Toggle Two-Page View",
        icon: <Columns2 size={16} />,
        disabled: noFile,
        run: () =>
          runAndClose(() => {
            const { pageLayout, setPageLayout } = useViewerStore.getState();
            setPageLayout(pageLayout === "two" ? "single" : "two");
          }),
      },
      {
        id: "view-cover-page",
        group: "View",
        label: "Toggle Cover Page in Two-Page View",
        icon: <BookOpen size={16} />,
        disabled: noFile || !twoPage,
        run: () =>
          runAndClose(() => {
            const { coverPage, setCoverPage } = useViewerStore.getState();
            setCoverPage(!coverPage);
          }),
      },
      {
        id: "view-full-screen",
        group: "View",
        label: "Toggle Full Screen",
        icon: <Maximize size={16} />,
        shortcut: "F",
        disabled: noFile,
        run: () => runAndClose(() => void toggleFullscreen()),
      },
      {
        id: "view-dark-theme",
        group: "View",
        label: "Toggle Dark Theme",
        icon: <Moon size={16} />,
        run: () => runAndClose(() => useViewerStore.getState().toggleTheme()),
      },
      {
        id: "view-attachments",
        group: "View",
        label: "Show Attachments",
        icon: <Paperclip size={16} />,
        disabled: noFile || !hasAttachments,
        run: () => runAndClose(showAttachments),
      },
      {
        id: "view-layers",
        group: "View",
        label: "Show Layers",
        icon: <Layers size={16} />,
        disabled: noFile || !hasLayers,
        run: () => runAndClose(showLayers),
      },
      {
        id: "extract",
        group: "Export",
        label: "Scan this page to text (OCR)",
        icon: <ScanText size={16} />,
        disabled: noFile || ocrBusy,
        run: () => runAndClose(actions.extractText),
      },
      {
        id: "extract-all",
        group: "Export",
        label: "Scan all pages to text (OCR)",
        icon: <ScanSearch size={16} />,
        disabled: noFile || ocrBusy,
        run: () => runAndClose(actions.extractAllPages),
      },
      {
        id: "download",
        group: "Export",
        label: "Download PDF",
        icon: <Download size={16} />,
        shortcut: shortcutLabel("download"),
        disabled: noFile,
        run: () => runAndClose(() => void actions.downloadPdf()),
      },
      {
        id: "download-flattened",
        group: "Export",
        label: "Download with form flattened",
        icon: <Stamp size={16} />,
        disabled: noFile || !hasForm,
        run: () => runAndClose(() => void actions.downloadPdfFlattened()),
      },
      {
        id: "download-comments-native",
        group: "Export",
        label: "Download with editable comments",
        icon: <MessageSquare size={16} />,
        disabled: noFile || !hasComments,
        run: () => runAndClose(() => void actions.downloadPdfWithComments()),
      },
      {
        id: "download-comments-flattened",
        group: "Export",
        label: "Download with comments flattened",
        icon: <MessageSquareDashed size={16} />,
        disabled: noFile || !hasComments,
        run: () => runAndClose(() => void actions.downloadPdfCommentsFlattened()),
      },
      {
        id: "form-reset",
        group: "Export",
        label: "Reset form",
        icon: <Eraser size={16} />,
        disabled: noFile || !hasForm,
        run: () => runAndClose(actions.resetForm),
      },
      {
        id: "download-docx",
        group: "Export",
        label: "Download as a Word document (DOCX)",
        icon: <FileText size={16} />,
        disabled: noFile,
        run: () => runAndClose(() => void actions.downloadDocx()),
      },
      {
        id: "export-csv",
        group: "Export",
        label: "Export text as CSV",
        icon: <Table2 size={16} />,
        disabled: noFile,
        run: () => runAndClose(() => void actions.downloadCsv()),
      },
      {
        id: "compress",
        group: "Export",
        label: "Compress PDF…",
        icon: <Minimize2 size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.openCompressDialog),
      },
      {
        id: "export-page-images",
        group: "Export",
        label: "Export pages as images (PNG/JPEG)…",
        icon: <ImageDown size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.openExportPageImages),
      },
      {
        id: "save-embedded-images",
        group: "Export",
        label: "Save embedded images…",
        icon: <Images size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.openSaveEmbeddedImages),
      },
      {
        id: "remove-hidden-info",
        group: "Export",
        label: "Remove hidden information…",
        icon: <ShieldCheck size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.openRemoveHiddenInfo),
      },
      {
        id: "print-layout",
        group: "Export",
        label: "Print layout (pages per sheet, booklet)…",
        icon: <Printer size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.openPrintLayout),
      },
      {
        id: "accessibility-check",
        group: "Export",
        label: "Check accessibility…",
        icon: <Accessibility size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.openAccessibilityCheck),
      },
      {
        id: "export-pdfa",
        group: "Export",
        label: "Export as PDF/A…",
        icon: <Archive size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.openPdfaExport),
      },
      {
        id: "settings",
        group: "App",
        label: "Settings…",
        icon: <Settings size={16} />,
        shortcut: shortcutLabel("settings"),
        run: () => runAndClose(() => useSettingsUi.getState().open()),
      },
      {
        id: "shortcuts",
        group: "App",
        label: "Keyboard shortcuts",
        icon: <Keyboard size={16} />,
        shortcut: shortcutLabel("shortcuts"),
        run: () => runAndClose(() => useSettingsUi.getState().open("shortcuts")),
      },
      {
        id: "troubleshooting",
        group: "App",
        label: "Troubleshooting",
        icon: <Wrench size={16} />,
        run: () => runAndClose(() => useSettingsUi.getState().open("troubleshooting")),
      },
      {
        id: "protect",
        group: "Export",
        label: "Protect PDF (password & permissions)…",
        icon: <Lock size={16} />,
        disabled: noFile,
        run: () => runAndClose(actions.openProtectDialog),
      },
    ],
    // actions is recreated each render but its handlers read the store at call
    // time, so the static list is fine to memoize on the reactive inputs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      noFile,
      canUndo,
      canRedo,
      ocrBusy,
      hasHeaderFooter,
      hasWatermark,
      hasForm,
      hasComments,
      hasAttachments,
      hasLayers,
      twoPage,
      tabCount,
    ],
  );

  // In the order they are listed, group by group, so the arrow keys go down the list.
  const groups = useMemo(() => {
    const found = searchCommands(allActions, query);
    const order = query.trim() ? [...new Set(found.map((a) => a.group))] : GROUP_ORDER;
    return order
      .map((group) => ({ group, items: found.filter((a) => a.group === group) }))
      .filter((g) => g.items.length > 0);
  }, [query, allActions]);
  const filtered = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  // Keep the highlighted row in range whenever the filtered list shrinks.
  useEffect(() => {
    setActiveIndex((i) => Math.min(i, Math.max(0, filtered.length - 1)));
  }, [filtered.length]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const action = filtered[activeIndex];
      if (action && !action.disabled) action.run();
    }
  }

  // The flat index lines keyboard highlighting up across groups.
  let flatIndex = -1;

  return (
    <>
      <div className="palette-backdrop" onClick={onClose} />
      <div
        ref={trapRef}
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
      >
        <input
          ref={inputRef}
          className="palette-input"
          role="combobox"
          aria-label="Search commands"
          aria-expanded="true"
          aria-controls="palette-listbox"
          aria-activedescendant={filtered.length ? `palette-opt-${activeIndex}` : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder="What do you want to do?"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={onKeyDown}
        />
        <div className="palette-list" id="palette-listbox" role="listbox" aria-label="Commands">
          {filtered.length === 0 && <div className="palette-empty">No matching commands</div>}
          {groups.map(({ group, items }) => {
            return (
              <div key={group} role="group" aria-label={group}>
                <div className="palette-group-label" role="presentation">
                  {group}
                </div>
                {items.map((action) => {
                  flatIndex += 1;
                  const isActive = flatIndex === activeIndex;
                  return (
                    <button
                      key={action.id}
                      type="button"
                      id={`palette-opt-${flatIndex}`}
                      role="option"
                      aria-selected={isActive}
                      className={isActive ? "palette-item active" : "palette-item"}
                      disabled={action.disabled}
                      onClick={action.run}
                      onMouseMove={() => setActiveIndex(filtered.indexOf(action))}
                    >
                      <span className="palette-item-icon">{action.icon}</span>
                      <span className="palette-item-label">{action.label}</span>
                      {action.shortcut && (
                        <span className="palette-item-shortcut">{action.shortcut}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

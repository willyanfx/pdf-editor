import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Accessibility,
  ChevronLeft,
  ChevronRight,
  Combine,
  Crop,
  Diff,
  Droplets,
  Files,
  FilePlus,
  ImagePlus,
  Info,
  Loader2,
  MessagesSquare,
  PanelLeft,
  Printer,
  RotateCcw,
  RotateCw,
  Scaling,
  Scissors,
  ShieldCheck,
  Signature,
  TextSearch,
  Trash2,
  Undo2,
} from "lucide-react";
import { useEditorStore, type EditorMode } from "../store/useEditorStore";
import { useBookmarksUiStore, type SidePanelTab } from "../store/useBookmarksUiStore";
import { useToolGroupStore } from "../store/useToolGroupStore";
import { useViewerStore } from "../store/useViewerStore";
import { useEditorActions } from "../hooks/useEditorActions";
import { isAnnotation } from "../lib/annotations";
import { shortcutLabel } from "../lib/shortcuts";
import { IconTheme } from "./icons";
import { OcrMenu } from "./OcrMenu";
import { RedactMenu } from "./RedactMenu";
import { ShapesMenu, StampMenu } from "./ShapesMenu";
import { StampsMenu } from "./StampsMenu";
import { GROUP_LABEL, TOOLS, toolTitle } from "./toolCatalog";

type Props = {
  onFind: () => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
};

/** The tools of the open group, and how to use the one that is on. Its height never
 * changes, so nothing under it moves and nothing covers the page. */
export function ToolRow({ onFind, sidebarOpen, onToggleSidebar }: Props) {
  const group = useToolGroupStore((s) => s.group);

  return (
    <div className="tool-row">
      <IconTheme size={18}>
        <ToolScroller key={group} label={`${GROUP_LABEL[group]} tools`}>
          {group === "select" && (
            <>
              <ModeButton mode="select" />
              <ModeButton mode="hand" />
              <span className="tool-sep" />
              <ToolButton
                icon={<TextSearch />}
                label="Find text"
                title={`Find and replace text (${shortcutLabel("find")})`}
                onClick={onFind}
              />
              <ToolButton
                icon={<PanelLeft />}
                label="Sidebar"
                title="Pages, bookmarks and comments"
                active={sidebarOpen}
                toggle
                onClick={onToggleSidebar}
              />
            </>
          )}
          {group === "edit" && <EditTools />}
          {group === "comment" && (
            <>
              <ModeButton mode="comment" />
              <ModeButton mode="highlight" />
              <ModeButton mode="underline" />
              <ModeButton mode="strikeout" />
              <ModeButton mode="ink" />
              <ShapesMenu />
              <StampMenu />
              <span className="tool-sep" />
              <CommentsToggle {...{ sidebarOpen, onToggleSidebar }} />
            </>
          )}
          {group === "sign" && <SignTools />}
          {group === "pages" && <PageTools {...{ sidebarOpen, onToggleSidebar }} />}
          {group === "more" && <MoreTools />}
        </ToolScroller>
        <ToolStatus />
      </IconTheme>
    </div>
  );
}

function ToolButton({
  icon,
  label,
  title,
  active,
  toggle,
  disabled,
  danger,
  badge,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  title?: string;
  active?: boolean;
  /** Stays on until pressed again, so it says whether it is on. */
  toggle?: boolean;
  disabled?: boolean;
  danger?: boolean;
  badge?: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={"tool-btn" + (active ? " active" : "") + (danger ? " danger" : "")}
      title={title}
      aria-pressed={toggle ? !!active : undefined}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
      <span>{label}</span>
      {!!badge && <span className="tool-badge">{badge > 99 ? "99+" : badge}</span>}
    </button>
  );
}

/** A tool that stays in the hand: pressing it picks it up. */
function ModeButton({ mode }: { mode: EditorMode }) {
  const active = useEditorStore((s) => s.mode === mode);
  const { setMode } = useEditorActions();
  return (
    <ToolButton
      icon={TOOLS[mode].icon}
      label={TOOLS[mode].name}
      title={toolTitle(mode)}
      active={active}
      toggle
      onClick={() => setMode(mode)}
    />
  );
}

function EditTools() {
  const { pickImage } = useEditorActions();
  return (
    <>
      <ModeButton mode="editText" />
      <ModeButton mode="addText" />
      <ToolButton
        icon={<ImagePlus />}
        label="Add image"
        title="Place a picture on this page"
        onClick={pickImage}
      />
      <span className="tool-sep" />
      <OcrMenu />
      <span className="tool-split">
        <ModeButton mode="redact" />
        <RedactMenu />
      </span>
    </>
  );
}

function SignTools() {
  const { openSignature } = useEditorActions();
  return (
    <>
      <ToolButton
        icon={<Signature />}
        label="Add signature"
        title="Draw, type or upload your signature"
        onClick={openSignature}
      />
      <ModeButton mode="signZones" />
    </>
  );
}

type SidebarProps = Pick<Props, "sidebarOpen" | "onToggleSidebar">;

/** Whether the sidebar shows `tab`, and a function that shows or hides it. */
function useSidebarTab(tab: SidePanelTab, { sidebarOpen, onToggleSidebar }: SidebarProps) {
  const current = useBookmarksUiStore((s) => s.tab);
  const showTab = useBookmarksUiStore((s) => s.showTab);
  const shown = sidebarOpen && current === tab;
  return [shown, () => (shown ? onToggleSidebar() : showTab(tab))] as const;
}

function CommentsToggle(props: SidebarProps) {
  const count = useEditorStore((s) => s.edits.filter(isAnnotation).length);
  const [shown, toggle] = useSidebarTab("comments", props);
  return (
    <ToolButton
      icon={<MessagesSquare />}
      label="All comments"
      title="List every note and mark"
      active={shown}
      toggle
      badge={count}
      onClick={toggle}
    />
  );
}

function PageTools(props: SidebarProps) {
  const page = useEditorStore((s) => s.selectedPageIndex);
  const op = useEditorStore((s) => s.pageOps.find((o) => o.pageIndex === s.selectedPageIndex));
  const isOnlyPage = useEditorStore((s) => (s.pageOrder.length || s.numPages) <= 1);
  // Crop and resize take over a page until they are applied or cancelled.
  const busy = useViewerStore((s) => s.pageTool !== null);
  const setPageOp = useEditorStore((s) => s.setPageOp);
  const { addPages, rotatePage, startCrop, startPageResize, deletePage } = useEditorActions();
  const [listShown, toggleList] = useSidebarTab("pages", props);

  return (
    <>
      <ToolButton
        icon={<Files />}
        label="Page list"
        title="See every page, and drag to reorder"
        active={listShown}
        toggle
        onClick={toggleList}
      />
      <ToolButton
        icon={<FilePlus />}
        label="Add pages"
        title="Add pages from other files"
        onClick={addPages}
      />
      <span className="tool-sep" />
      {/* Which page the next buttons change: the one the view controls show too. */}
      <span className="tool-target">Page {page + 1}</span>
      <ToolButton
        icon={<RotateCcw />}
        label="Rotate left"
        title={`Turn page ${page + 1} to the left`}
        disabled={busy}
        onClick={() => rotatePage(-90)}
      />
      <ToolButton
        icon={<RotateCw />}
        label="Rotate right"
        title={`Turn page ${page + 1} to the right`}
        disabled={busy}
        onClick={() => rotatePage(90)}
      />
      <ToolButton
        icon={<Crop />}
        label="Crop"
        title={`Cut page ${page + 1} down to a part of it`}
        disabled={busy}
        onClick={startCrop}
      />
      <ToolButton
        icon={<Scaling />}
        label="Resize"
        title={`Change the size of page ${page + 1}`}
        disabled={busy}
        onClick={() => startPageResize()}
      />
      {(!!(op?.rotation && op.rotation % 360) || op?.crop) && (
        <ToolButton
          icon={<Undo2 />}
          label="Reset page"
          title={`Undo the turns and crop made to page ${page + 1}`}
          disabled={busy}
          onClick={() => setPageOp(page, { rotation: 0, crop: undefined })}
        />
      )}
      <ToolButton
        icon={<Trash2 />}
        label="Delete page"
        title={isOnlyPage ? "Can’t delete the only page" : `Delete page ${page + 1}`}
        danger
        disabled={busy || isOnlyPage}
        onClick={() => deletePage()}
      />
      <span className="tool-sep" />
      <StampsMenu />
      <WatermarkButton />
    </>
  );
}

function WatermarkButton() {
  const on = useEditorStore((s) => !!s.pageStamps.watermark);
  const { openWatermark } = useEditorActions();
  return (
    <ToolButton
      icon={<Droplets />}
      label="Watermark"
      title={on ? "Change or remove the watermark" : "Put text or a picture behind every page"}
      active={on}
      onClick={openWatermark}
    />
  );
}

function MoreTools() {
  const actions = useEditorActions();
  return (
    <>
      <ToolButton
        icon={<Combine />}
        label="Combine"
        title="Join several files into one PDF"
        onClick={actions.openCombine}
      />
      <ToolButton
        icon={<Scissors />}
        label="Split"
        title="Cut this PDF into several files"
        onClick={actions.openSplit}
      />
      <ToolButton
        icon={<Diff />}
        label="Compare"
        title="See what changed between two PDFs"
        onClick={actions.openCompare}
      />
      <span className="tool-sep" />
      <ToolButton
        icon={<Printer />}
        label="Print layout"
        title="Several pages per sheet, or a booklet"
        onClick={actions.openPrintLayout}
      />
      <ToolButton
        icon={<Accessibility />}
        label="Accessibility"
        title="Check that screen readers can read this PDF"
        onClick={actions.openAccessibilityCheck}
      />
      <ToolButton
        icon={<ShieldCheck />}
        label="Hidden info"
        title="Remove hidden information before sharing"
        onClick={actions.openRemoveHiddenInfo}
      />
      <ToolButton
        icon={<Info />}
        label="Properties"
        title="Title, author and other document details"
        onClick={actions.openMetadata}
      />
    </>
  );
}

/** The open group's tools. In a narrow window they scroll sideways, with an arrow at
 * each end that has more. */
function ToolScroller({ label, children }: { label: string; children: ReactNode }) {
  const mode = useEditorStore((s) => s.mode);
  const viewRef = useRef<HTMLDivElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ before: false, after: false });

  function measure() {
    const el = viewRef.current;
    if (!el) return;
    const before = el.scrollLeft > 1;
    const after = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setMore((was) => (was.before === before && was.after === after ? was : { before, after }));
  }

  useEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(viewRef.current!);
    observer.observe(toolsRef.current!);
    return () => observer.disconnect();
  }, []);

  // A tool picked by its key may be out of sight.
  useEffect(() => {
    viewRef.current
      ?.querySelector(".tool-btn.active")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [mode]);

  function scroll(direction: 1 | -1) {
    const el = viewRef.current;
    el?.scrollBy({ left: direction * el.clientWidth * 0.7, behavior: "smooth" });
  }

  return (
    <div className="tool-scroller">
      <div
        ref={viewRef}
        className="tool-row-tools"
        role="toolbar"
        aria-label={label}
        onScroll={measure}
      >
        <div ref={toolsRef} className="tool-row-content">
          {children}
        </div>
      </div>
      {more.before && (
        <button
          type="button"
          className="tool-more before"
          aria-label="Show earlier tools"
          title="Show earlier tools"
          onClick={() => scroll(-1)}
        >
          <ChevronLeft />
        </button>
      )}
      {more.after && (
        <button
          type="button"
          className="tool-more after"
          aria-label="Show more tools"
          title="Show more tools"
          onClick={() => scroll(1)}
        >
          <ChevronRight />
        </button>
      )}
    </div>
  );
}

/** The end of the row: text recognition while it runs, else how to use the tool that
 * is on and the way out of it. */
function ToolStatus() {
  const mode = useEditorStore((s) => s.mode);
  const group = useToolGroupStore((s) => s.group);
  const ocrBusy = useEditorStore((s) => s.ocrBusy);
  const ocrProgress = useEditorStore((s) => s.ocrProgress);
  const ocrAll = useEditorStore((s) => s.ocrAllProgress);
  const cancelOcrAll = useEditorStore((s) => s.cancelOcrAll);
  const { setMode } = useEditorActions();

  if (ocrBusy) {
    return (
      <div className="tool-hint" role="status">
        <Loader2 size={16} className="ocr-spinner" aria-hidden="true" />
        <span className="tool-hint-progress">
          {ocrAll
            ? `Reading page ${ocrAll.current} of ${ocrAll.total}…`
            : `Reading text… ${Math.round(ocrProgress * 100)}%`}
        </span>
        {/* Reading a single page can't be stopped partway. */}
        {ocrAll && (
          <button
            type="button"
            className="tool-hint-done"
            aria-label="Cancel reading"
            onClick={cancelOcrAll}
          >
            Cancel
          </button>
        )}
      </div>
    );
  }
  if (mode === "select" && group !== "select") return null;
  return (
    <div className="tool-hint" role="status">
      <span className="tool-hint-text" title={TOOLS[mode].hint}>
        {TOOLS[mode].hint}
      </span>
      {mode !== "select" && (
        <button type="button" className="tool-hint-done" onClick={() => setMode("select")}>
          Done <kbd>{shortcutLabel("escape")}</kbd>
        </button>
      )}
    </div>
  );
}

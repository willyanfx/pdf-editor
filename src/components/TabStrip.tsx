import { useEffect, useRef } from "react";
import { FileText, Plus, X } from "lucide-react";
import { isDocumentDirty, useEditorStore } from "../store/useEditorStore";
import { usePreferencesStore } from "../store/usePreferencesStore";
import { useTabsStore } from "../store/useTabsStore";
import { closeTab, stepTab, switchTab } from "../lib/tabs";
import { shortcutLabel } from "../lib/shortcuts";

/** Whether the strip is on screen: with two or more documents, or always if so
 * chosen in Settings (then the first document already gets a tab). */
export function useTabStripShown(): boolean {
  const count = useTabsStore((s) => s.tabs.length);
  const always = usePreferencesStore((s) => s.tabStrip === "always");
  return count > 1 || (always && count === 1);
}

/** The open documents, one tab each, under the top bar. */
export function TabStrip({ onOpen }: { onOpen: () => void }) {
  const tabs = useTabsStore((s) => s.tabs);
  const activeId = useTabsStore((s) => s.activeId);
  const activeName = useEditorStore((s) => s.file?.name);
  const activeDirty = useEditorStore((s) => isDocumentDirty(s));

  const listRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    listRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeId, tabs.length]);

  function onKeyDown(e: React.KeyboardEvent) {
    const delta = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    e.stopPropagation(); // the arrows also nudge the selected edit
    stepTab(delta);
    requestAnimationFrame(() =>
      listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus(),
    );
  }

  return (
    <div className="tab-strip">
      <div ref={listRef} className="tab-list" role="tablist" aria-label="Open documents">
        {tabs.map((tab) => {
          const active = tab.id === activeId;
          const name = (active && activeName) || tab.name;
          const dirty = active ? activeDirty : tab.dirty;
          return (
            <div
              key={tab.id}
              className={active ? "doc-tab active" : "doc-tab"}
              role="presentation"
              // Middle-click closes, as in a browser.
              onMouseDown={(e) => e.button === 1 && e.preventDefault()}
              onAuxClick={(e) => e.button === 1 && void closeTab(tab.id)}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                className="doc-tab-name"
                title={dirty ? `${name} (changes not downloaded)` : name}
                onClick={() => switchTab(tab.id)}
                onKeyDown={onKeyDown}
              >
                <FileText size={14} aria-hidden="true" />
                <span>{name}</span>
                {dirty && <span className="doc-tab-dot" role="img" aria-label="Edited" />}
              </button>
              <button
                type="button"
                className="doc-tab-close"
                title={active ? `Close (${shortcutLabel("tab-close")})` : "Close"}
                aria-label={`Close ${name}`}
                onClick={() => void closeTab(tab.id)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="tab-add"
        title={`Open files in new tabs (${shortcutLabel("open")})`}
        aria-label="Open files in new tabs"
        onClick={onOpen}
      >
        <Plus size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

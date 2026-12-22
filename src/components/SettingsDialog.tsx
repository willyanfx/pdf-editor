import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Keyboard, Palette, SlidersHorizontal, Wrench, X } from "lucide-react";
import { useCommentsUiStore, ANONYMOUS } from "../store/useCommentsUiStore";
import { askChoice } from "../store/useChoiceStore";
import { useEditorStore, type OcrEngine } from "../store/useEditorStore";
import {
  usePreferencesStore,
  type OpenSeveral,
  type TabStripMode,
} from "../store/usePreferencesStore";
import { useSettingsUi, type SettingsPage } from "../store/useSettingsUi";
import { useToastStore } from "../store/useToastStore";
import { useViewerStore } from "../store/useViewerStore";
import { useFocusTrap } from "../hooks/useFocusTrap";
import type { AnnotationMode } from "../lib/annotationExport";
import type { PageLayout } from "../lib/pageLayout";
import type { ThemeChoice } from "../lib/theme";
import { SHORTCUTS, formatCombo, type Shortcut, type ShortcutGroup } from "../lib/shortcuts";
import {
  deleteOcrModels,
  describeDiagnostics,
  formatBytes,
  readDiagnostics,
  resetSettings,
  type Diagnostics,
} from "../lib/troubleshooting";
import { isWebGpuAvailable } from "../lib/vlmOcr/env";

const PAGES: { id: SettingsPage; label: string; icon: ReactNode }[] = [
  { id: "general", label: "General", icon: <SlidersHorizontal size={16} /> },
  { id: "appearance", label: "Appearance", icon: <Palette size={16} /> },
  { id: "shortcuts", label: "Keyboard shortcuts", icon: <Keyboard size={16} /> },
  { id: "troubleshooting", label: "Troubleshooting", icon: <Wrench size={16} /> },
];

/** App settings. Every change applies at once and is remembered by the browser. */
export function SettingsDialog() {
  const page = useSettingsUi((s) => s.page);
  const open = useSettingsUi((s) => s.open);
  const close = useSettingsUi((s) => s.close);
  const trapRef = useFocusTrap<HTMLDivElement>(page !== null, close);
  if (!page) return null;

  return (
    <>
      <div className="palette-backdrop" onClick={close} />
      <div
        ref={trapRef}
        className="split-dialog settings"
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
      >
        <nav className="settings-nav" aria-label="Settings pages">
          <h2>Settings</h2>
          {PAGES.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-current={p.id === page ? "page" : undefined}
              onClick={() => open(p.id)}
            >
              {p.icon}
              <span>{p.label}</span>
            </button>
          ))}
        </nav>
        <div className="settings-page">
          <div className="sig-header">
            <h3>{PAGES.find((p) => p.id === page)?.label}</h3>
            <button type="button" className="sig-close" onClick={close} aria-label="Close">
              <X size={16} />
            </button>
          </div>
          {page === "general" && <GeneralPage />}
          {page === "appearance" && <AppearancePage />}
          {page === "shortcuts" && <ShortcutsPage />}
          {page === "troubleshooting" && <TroubleshootingPage />}
        </div>
      </div>
    </>
  );
}

/** A labelled setting: what it is on the left, its control on the right. */
function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="settings-row">
      <span className="settings-label">
        {label}
        {hint && <small>{hint}</small>}
      </span>
      {children}
    </label>
  );
}

function Choice<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; disabled?: boolean }[];
  onChange: (value: T) => void;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => (
        <option key={o.value} value={o.value} disabled={o.disabled}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function GeneralPage() {
  const { openSeveral, tabStrip, setOpenSeveral, setTabStrip } = usePreferencesStore();
  const { authorName, exportMode, setAuthorName, setExportMode } = useCommentsUiStore();
  const ocrEngine = useEditorStore((s) => s.ocrEngine);
  const setOcrEngine = useEditorStore((s) => s.setOcrEngine);
  const ocrBusy = useEditorStore((s) => s.ocrBusy);
  const webgpu = isWebGpuAvailable();

  return (
    <>
      <section>
        <h4>Tabs</h4>
        <Row label="Opening several files">
          <Choice<OpenSeveral>
            value={openSeveral}
            onChange={setOpenSeveral}
            options={[
              { value: "ask", label: "Ask each time" },
              { value: "tabs", label: "Separate tabs" },
              { value: "combine", label: "Combine into one PDF" },
            ]}
          />
        </Row>
        <Row label="Show tabs">
          <Choice<TabStripMode>
            value={tabStrip}
            onChange={setTabStrip}
            options={[
              { value: "auto", label: "With two or more files" },
              { value: "always", label: "Always" },
            ]}
          />
        </Row>
      </section>
      <section>
        <h4>Notes and comments</h4>
        <Row label="Your name" hint="Shown on the notes you write">
          <input
            type="text"
            value={authorName}
            placeholder={ANONYMOUS}
            maxLength={60}
            onChange={(e) => setAuthorName(e.target.value)}
          />
        </Row>
        <Row
          label="When downloading"
          hint={
            exportMode === "native"
              ? "Notes can be read and edited in other PDF apps"
              : "Marks are drawn into the page, without your written notes"
          }
        >
          <Choice<AnnotationMode>
            value={exportMode}
            onChange={setExportMode}
            options={[
              { value: "native", label: "Keep as comments" },
              { value: "flatten", label: "Flatten into the page" },
            ]}
          />
        </Row>
      </section>
      <section>
        <h4>Text recognition (OCR)</h4>
        <Row
          label="Engine"
          hint={
            webgpu
              ? "AI downloads a model of about 275 MB the first time"
              : "The AI engine needs a browser with WebGPU"
          }
        >
          <select
            value={ocrEngine}
            disabled={ocrBusy}
            onChange={(e) => setOcrEngine(e.target.value as OcrEngine)}
          >
            <option value="tesseract">Standard</option>
            <option value="florence2" disabled={!webgpu}>
              AI (Florence-2)
            </option>
            <option value="paddle">PaddleOCR (beta)</option>
          </select>
        </Row>
      </section>
    </>
  );
}

function AppearancePage() {
  const themeChoice = useViewerStore((s) => s.themeChoice);
  const setThemeChoice = useViewerStore((s) => s.setThemeChoice);
  const pageLayout = useViewerStore((s) => s.pageLayout);
  const setPageLayout = useViewerStore((s) => s.setPageLayout);
  const coverPage = useViewerStore((s) => s.coverPage);
  const setCoverPage = useViewerStore((s) => s.setCoverPage);

  return (
    <section>
      <Row label="Theme">
        <Choice<ThemeChoice>
          value={themeChoice}
          onChange={setThemeChoice}
          options={[
            { value: "system", label: "Match my computer" },
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ]}
        />
      </Row>
      <Row label="Pages">
        <Choice<PageLayout>
          value={pageLayout}
          onChange={setPageLayout}
          options={[
            { value: "single", label: "One at a time" },
            { value: "two", label: "Two side by side" },
          ]}
        />
      </Row>
      <Row label="First page on its own" hint="Like a book cover, with two pages side by side">
        <input
          type="checkbox"
          checked={coverPage}
          disabled={pageLayout !== "two"}
          onChange={(e) => setCoverPage(e.target.checked)}
        />
      </Row>
    </section>
  );
}

function ShortcutsPage() {
  const [query, setQuery] = useState("");
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const found = new Map<ShortcutGroup, Shortcut[]>();
    for (const s of SHORTCUTS) {
      const text = [s.label, s.group, ...s.keys.map((k) => formatCombo(k))].join(" ");
      if (q && !text.toLowerCase().includes(q)) continue;
      found.set(s.group, [...(found.get(s.group) ?? []), s]);
    }
    return [...found];
  }, [query]);

  return (
    <>
      <input
        type="search"
        className="settings-search"
        placeholder="Search shortcuts"
        aria-label="Search shortcuts"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {groups.length === 0 && <p className="settings-note">No shortcut matches “{query}”.</p>}
      {groups.map(([group, items]) => (
        <section key={group}>
          <h4>{group}</h4>
          <dl className="shortcut-list">
            {items.map((s) => (
              <div key={s.id}>
                <dt>{s.label}</dt>
                <dd>
                  <kbd>{formatCombo(s.keys[0])}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </>
  );
}

const PROBLEMS: { question: string; answer: string }[] = [
  {
    question: "I can’t select or edit the text",
    answer:
      "The page is probably a scan, which is a picture of text. Open the text recognition (OCR) menu in the left toolbar and choose This page or All pages.",
  },
  {
    question: "Text recognition is slow or gets words wrong",
    answer:
      "Try another engine under General. If one stopped working, delete the downloaded models below so they are fetched again.",
  },
  {
    question: "My notes are missing from the downloaded PDF",
    answer:
      "Under General, set When downloading to Keep as comments, then download again. Flattening leaves out what you wrote.",
  },
  {
    question: "A link won’t open with Open from URL",
    answer:
      "Many sites don’t let other sites read their files. Download the PDF in your browser, then drop it here.",
  },
  {
    question: "The tab closed before I downloaded my work",
    answer:
      "Open the editor again in the same browser. It offers to recover changes made up to a couple of seconds before it closed.",
  },
];

function TroubleshootingPage() {
  const [info, setInfo] = useState<Diagnostics | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToastStore((s) => s.addToast);

  useEffect(() => {
    let cancelled = false;
    void readDiagnostics().then((d) => !cancelled && setInfo(d));
    return () => {
      cancelled = true;
    };
  }, []);

  async function copyDetails() {
    if (!info) return;
    try {
      await navigator.clipboard.writeText(describeDiagnostics(info));
      toast("Details copied", "success");
    } catch {
      toast("The browser didn’t allow copying.", "error");
    }
  }

  async function onDeleteModels() {
    setBusy(true);
    try {
      await deleteOcrModels();
      setInfo(await readDiagnostics());
      toast("OCR models deleted. They download again when you next use them.", "success");
    } catch {
      toast("Could not delete the OCR models.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function onReset() {
    const answer = await askChoice(
      "Reset all settings?",
      "Theme, layout, tabs, notes and text recognition go back to how they were on your first visit. Open documents aren’t touched.",
      [{ id: "reset", label: "Reset", danger: true }],
    );
    if (answer !== "reset") return;
    resetSettings();
    toast("Settings reset", "success");
  }

  const status: { label: string; ok: boolean; text: string }[] = info
    ? [
        {
          label: "Recovering unsaved work",
          ok: info.autosave,
          text: info.autosave ? "On" : "Off: this browser blocks storage",
        },
        {
          label: "Standard text recognition",
          ok: info.threads,
          text: info.threads ? "Full speed" : "Works, on one processor core",
        },
        {
          label: "AI text recognition",
          ok: info.webgpu,
          text: info.webgpu ? "Available" : "Not in this browser (no WebGPU)",
        },
      ]
    : [];

  return (
    <>
      <section>
        <h4>Common problems</h4>
        {PROBLEMS.map((p) => (
          <details key={p.question} className="settings-problem">
            <summary>{p.question}</summary>
            <p>{p.answer}</p>
          </details>
        ))}
      </section>
      <section>
        <h4>This browser</h4>
        <dl className="shortcut-list">
          {status.map((s) => (
            <div key={s.label}>
              <dt>{s.label}</dt>
              <dd className={s.ok ? undefined : "is-limited"}>{s.text}</dd>
            </div>
          ))}
          {info?.storageUsed != null && (
            <div>
              <dt>Storage used by this site</dt>
              <dd>{formatBytes(info.storageUsed)}</dd>
            </div>
          )}
        </dl>
        <div className="settings-actions">
          <button
            type="button"
            className="sig-cancel"
            disabled={!info}
            onClick={() => void copyDetails()}
          >
            Copy details for a bug report
          </button>
        </div>
        <p className="settings-note">File names and contents are left out.</p>
      </section>
      <section>
        <h4>Start fresh</h4>
        <div className="settings-actions">
          <button
            type="button"
            className="sig-cancel"
            disabled={busy}
            onClick={() => void onDeleteModels()}
          >
            Delete downloaded OCR models
          </button>
          <button type="button" className="sig-cancel" onClick={() => void onReset()}>
            Reset settings…
          </button>
        </div>
      </section>
    </>
  );
}

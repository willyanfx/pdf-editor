import { useEffect, useEffectEvent, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * The bar for a tool that takes over a page (crop, page size). It floats above the
 * view controls, clear of the page's edges and corners, which are being dragged.
 * Escape cancels and Enter applies.
 */
export function PageToolBar({
  label,
  applyLabel,
  canApply,
  busy = false,
  onApply,
  onCancel,
  children,
}: {
  label: string;
  applyLabel: string;
  canApply: boolean;
  busy?: boolean;
  onApply: () => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== "Escape" && e.key !== "Enter") return;
    // A focused button or list acts on Enter itself.
    const target = e.target as HTMLElement | null;
    // Keys meant for a dialog, the command palette or a field elsewhere.
    if (document.querySelector('[aria-modal="true"]')) return;
    if (
      !barRef.current?.contains(target) &&
      target?.closest?.("input, textarea, select, [contenteditable]")
    ) {
      return;
    }
    if (e.key === "Enter" && target?.closest?.("button, select")) return;
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    if (e.key === "Escape") onCancel();
    else if (canApply) onApply();
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);

  return createPortal(
    <div ref={barRef} className="page-tool-bar" role="toolbar" aria-label={label}>
      {children}
      <button type="button" onClick={onCancel} disabled={busy}>
        Cancel
      </button>
      <button type="button" className="primary" disabled={!canApply || busy} onClick={onApply}>
        {applyLabel}
      </button>
    </div>,
    document.body,
  );
}

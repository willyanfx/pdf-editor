import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronDown } from "lucide-react";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { IconTheme } from "./icons";

type Props = {
  /** What the button shows. */
  children: ReactNode;
  /** Accessible name of the menu, and of the button when it has no text. */
  label: string;
  buttonLabel?: string;
  title?: string;
  className?: string;
  menuClassName?: string;
  active?: boolean;
  disabled?: boolean;
  chevron?: boolean;
  /** Which edge of the button the menu lines up with. */
  align?: "start" | "end";
  menu: (close: () => void) => ReactNode;
};

/**
 * A button with a menu under it. The menu is drawn over the page, outside the bar
 * it belongs to, because the bars scroll sideways in narrow windows and would clip
 * it. Arrow keys move through it; Esc or a click elsewhere closes it.
 */
export function MenuButton({
  children,
  label,
  buttonLabel,
  title,
  className = "tool-btn",
  menuClassName = "",
  active,
  disabled,
  chevron = true,
  align = "start",
  menu,
}: Props) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<React.CSSProperties>({});
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const id = useId();
  const close = () => setOpen(false);
  const menuRef = useFocusTrap<HTMLDivElement>(open, close);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = buttonRef.current?.getBoundingClientRect();
      const width = menuRef.current?.offsetWidth ?? 0;
      if (!r) return;
      const left = align === "end" ? r.right - width : r.left;
      const top = r.bottom + 6;
      setAt({
        top,
        left: Math.max(8, Math.min(left, window.innerWidth - width - 8)),
        maxHeight: window.innerHeight - top - 8,
      });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, align, menuRef]);

  function onKeyDown(e: React.KeyboardEvent) {
    // Fields in a menu use the arrows themselves.
    if ((e.target as HTMLElement).closest("input, select, textarea")) return;
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation(); // the arrows also nudge the selected edit
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>("button:not([disabled]), input") ?? [],
    );
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + step + items.length) % items.length]?.focus();
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={className + (active || open ? " active" : "")}
        title={open ? undefined : title}
        aria-label={buttonLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        {children}
        {chevron && <ChevronDown size={14} className="menu-chevron" />}
      </button>
      {open &&
        createPortal(
          <>
            <div className="menu-backdrop" onMouseDown={close} />
            <div
              ref={menuRef}
              id={id}
              className={`menu ${menuClassName}`}
              style={at}
              role="dialog"
              aria-label={label}
              onKeyDown={onKeyDown}
            >
              <IconTheme>{menu(close)}</IconTheme>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}

/** One line of a menu. */
export function MenuItem({
  icon,
  children,
  shortcut,
  hint,
  disabled,
  onClick,
}: {
  icon?: ReactNode;
  children: ReactNode;
  shortcut?: string;
  /** A second, quieter line. */
  hint?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="menu-item" disabled={disabled} onClick={onClick}>
      {icon}
      <span className="menu-item-text">
        {children}
        {hint && <small>{hint}</small>}
      </span>
      {shortcut && <kbd aria-hidden="true">{shortcut}</kbd>}
    </button>
  );
}

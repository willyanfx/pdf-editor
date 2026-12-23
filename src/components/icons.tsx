import type { ReactNode } from "react";
import { createLucideIcon, LucideProvider } from "lucide-react";

/** Line thickness of every icon, in screen px. */
const ICON_STROKE = 1.6;

/**
 * Gives every icon the same line thickness. Lucide draws on a 24px grid and
 * scales the lines with the icon, so without this a 14px icon has much thinner
 * lines than a 20px one next to it. Sizes in use: 20 in the rail, 18 in the bars,
 * 16 in menus and dialogs, 14 inline. `size` is for icons that don't set their own.
 */
export function IconTheme({ size = 16, children }: { size?: number; children: ReactNode }) {
  return (
    <LucideProvider size={size} strokeWidth={ICON_STROKE} absoluteStrokeWidth>
      {children}
    </LucideProvider>
  );
}

/** Redaction: a line of text blacked out. (An eye with a line through it reads as "hide".) */
export const Redact = createLucideIcon("redact", [
  ["path", { d: "M4 5h16", key: "top" }],
  [
    "rect",
    { x: "3", y: "9.5", width: "18", height: "5", rx: "1", fill: "currentColor", key: "bar" },
  ],
  ["path", { d: "M4 19h9", key: "bottom" }],
]);

/** Page sizes and units for the Page size dialog. No pdf-lib here. */

export type PageSize = { width: number; height: number };
export type Unit = "in" | "mm";

/** Portrait, in points (1/72 inch). */
export const PAGE_PRESETS: { id: string; label: string; size: PageSize }[] = [
  { id: "letter", label: "Letter (8.5 × 11 in)", size: { width: 612, height: 792 } },
  { id: "legal", label: "Legal (8.5 × 14 in)", size: { width: 612, height: 1008 } },
  { id: "tabloid", label: "Tabloid (11 × 17 in)", size: { width: 792, height: 1224 } },
  { id: "a3", label: "A3 (297 × 420 mm)", size: { width: 841.89, height: 1190.55 } },
  { id: "a4", label: "A4 (210 × 297 mm)", size: { width: 595.28, height: 841.89 } },
  { id: "a5", label: "A5 (148 × 210 mm)", size: { width: 419.53, height: 595.28 } },
];

export const POINTS_PER: Record<Unit, number> = { in: 72, mm: 72 / 25.4 };

/** The sides a page may have, in points: half an inch, and the PDF format's limit. */
export const MIN_SIDE = 36;
export const MAX_SIDE = 14_400;

export const isLandscape = (size: PageSize): boolean => size.width > size.height;

/** `size` lying down or standing up; a square stays as it is. */
export function oriented(size: PageSize, landscape: boolean): PageSize {
  const [short, long] = [size.width, size.height].sort((a, b) => a - b);
  return landscape ? { width: long, height: short } : { width: short, height: long };
}

/** The standard size this is, either way up, or null. */
export function presetOf(size: PageSize): string | null {
  const { width, height } = oriented(size, false);
  const close = (a: number, b: number) => Math.abs(a - b) < 1.5;
  return (
    PAGE_PRESETS.find((p) => close(p.size.width, width) && close(p.size.height, height))?.id ?? null
  );
}

/** A length in points as a number to show in `unit`. */
export function inUnit(points: number, unit: Unit): string {
  return String(Number((points / POINTS_PER[unit]).toFixed(unit === "in" ? 2 : 0)));
}

/** "8.5 × 11 in" */
export function describeSize(size: PageSize, unit: Unit): string {
  return `${inUnit(size.width, unit)} × ${inUnit(size.height, unit)} ${unit}`;
}

/** Inches where paper is sold in inches, millimetres elsewhere. */
export function localUnit(language: string): Unit {
  return /-(US|CA|MX|PH)\b/i.test(language) ? "in" : "mm";
}

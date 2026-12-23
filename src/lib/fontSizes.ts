const SIZES = [8, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64];

/** The sizes to choose from, with the text's own among them: text that came with the
 * PDF can be any size, and a list without it would show the wrong one. It takes the
 * place of a standard size that would read the same. */
export function sizeOptions(current: number): number[] {
  return [...SIZES.filter((s) => s !== Math.round(current)), current].sort((a, b) => a - b);
}

/**
 * A file conversion failure whose message is written for the user. Kept in a
 * module of its own so the open/convert call sites can check for it without
 * loading the (lazy) converters.
 */
export class ConversionError extends Error {}

/** The toast for a failed conversion: the error's own message when it has one. */
export function conversionErrorMessage(err: unknown): string {
  return err instanceof ConversionError ? err.message : "Could not convert that file.";
}

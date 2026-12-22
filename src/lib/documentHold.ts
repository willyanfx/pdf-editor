/*
 * Work that reads or rewrites the open document over several steps (an export, a
 * page change, OCR) must finish against the document it started with. It takes a
 * hold for as long as it runs, and tabs don't switch or close while one is held.
 */

const holds = new Map<symbol, string>();

/** Keep the current document on screen until the returned function is called.
 * `reason` is a short sentence without a full stop: "The PDF is being exported". */
export function holdDocument(reason: string): () => void {
  const hold = Symbol(reason);
  holds.set(hold, reason);
  return () => void holds.delete(hold);
}

/** Why the document can't be left right now, or null when it can. */
export function holdReason(): string | null {
  return holds.values().next().value ?? null;
}

/** Wrap an async action so that it holds the document while it runs. */
export function holding<A extends unknown[], T>(
  reason: string,
  action: (...args: A) => Promise<T>,
): (...args: A) => Promise<T> {
  return async (...args) => {
    const release = holdDocument(reason);
    try {
      return await action(...args);
    } finally {
      release();
    }
  };
}

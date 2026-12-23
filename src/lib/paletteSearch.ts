/** What the command palette searches in an entry. */
export type Searchable = { id: string; group: string; label: string };

/** Other words people use for a command, by id: what they'd type when the app calls it
 * something else. */
const KEYWORDS: Record<string, string> = {
  open: "load import file photo picture word excel html convert docx",
  "open-url": "link web address internet",
  "new-blank": "create empty document",
  "tab-close": "exit",
  merge: "join append put together",
  split: "separate cut divide",
  compare: "difference changes versions",
  metadata: "info title author details",
  undo: "back revert mistake",
  redo: "again repeat",
  find: "search replace text word change",
  "mode-hand": "pan move scroll",
  "mode-edit": "change replace correct rewrite modify words",
  "mode-ocr": "scan recognize read scanned",
  "add-text": "type write insert box",
  "add-image": "photo picture logo insert png jpg",
  "add-signature": "signature initials sign autograph",
  "find-signature-zones": "where to sign",
  "ann-highlight": "marker yellow mark",
  "ann-comment": "sticky comment annotate",
  "ann-strikeout": "cross out strikethrough",
  "ann-rectangle": "box square shape",
  "ann-oval": "circle ellipse shape",
  "ann-line": "shape",
  "ann-arrow": "pointer shape",
  "ann-polygon": "shape",
  "ann-cloud": "revision shape",
  "ann-ink": "pen pencil handwriting scribble",
  "redact-mark": "black out hide erase remove censor",
  "redact-search": "black out hide find censor",
  "page-add": "insert append import",
  "page-rotate": "turn sideways right",
  "page-rotate-left": "turn sideways anticlockwise",
  "page-crop": "trim cut margins",
  "page-reset": "undo rotation crop turn",
  "page-size": "dimensions a4 letter bigger smaller",
  "page-size-dialog": "dimensions a4 letter bigger smaller",
  "page-delete": "remove erase",
  "pages-delete": "remove erase",
  "pages-duplicate": "copy",
  "pages-extract": "save separate",
  "stamp-header-footer": "top bottom title",
  "stamp-page-numbers": "numbering",
  "stamp-watermark": "draft confidential logo background",
  "view-dark-theme": "night light mode color appearance",
  "view-two-page": "side by side spread",
  extract: "scan recognize read scanned searchable",
  "extract-all": "scan recognize read scanned searchable",
  download: "save export",
  "download-docx": "word doc document convert save",
  "export-csv": "excel spreadsheet table convert save",
  compress: "reduce smaller shrink size file email",
  "export-page-images": "jpg photo picture convert save",
  "save-embedded-images": "photo picture extract",
  "remove-hidden-info": "private metadata sanitize clean",
  "print-layout": "printer sheet booklet n-up",
  "accessibility-check": "screen reader a11y",
  "export-pdfa": "archive long term",
  protect: "lock encrypt secure unlock remove",
  shortcuts: "keys hotkeys help",
  settings: "preferences options",
  troubleshooting: "help problem reset",
};

/** The commands that have every word typed, each at the start of a word. Those with
 * all of them in their name come first, so other names only fill in behind. */
export function searchCommands<T extends Searchable>(commands: T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return commands;
  const starts = (text: string) => {
    const spaced = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")}`;
    return (word: string) => spaced.includes(` ${word}`);
  };
  const byName: T[] = [];
  const byOther: T[] = [];
  for (const c of commands) {
    if (words.every(starts(c.label)) || c.label.toLowerCase().includes(words.join(" "))) {
      byName.push(c);
    } else if (words.every(starts(`${c.label} ${c.group} ${KEYWORDS[c.id] ?? ""}`))) {
      byOther.push(c);
    }
  }
  return [...byName, ...byOther];
}

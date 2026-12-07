/**
 * Fix-ups applied to docx-preview's parsed document model before it is
 * rendered, to bring its pagination closer to Word's. Pure functions over
 * plain objects, so they are unit-testable without a DOM.
 *
 * docx-preview's model isn't typed (its `WordDocument` is `any`); `ModelNode`
 * is the slice of its shape these functions touch.
 */

import * as dingbats from "dingbat-to-unicode";

export type ModelNode = {
  type?: string;
  children?: ModelNode[];
  className?: string;
  styleName?: string;
  /** Paragraph: closes a section (the section's own properties). */
  sectionProps?: { type?: string };
  /** Paragraph: keep on the same page as the next paragraph. */
  keepNext?: boolean;
  /** Break element: "page" | "column" | "textWrapping" | "lastRenderedPageBreak". */
  break?: string;
  /** Table row: repeat at the top of each page. docx-preview parses a bare
   * `<w:tblHeader/>` (Word's usual form, meaning true) as null. */
  isHeader?: boolean | null;
  /** Complex-field marker: "begin" | "separate" | "end". */
  charType?: string;
  /** Field instruction text (instrText) or simple-field instruction. */
  text?: string;
  instruction?: string;
  fieldRun?: boolean;
  cssStyle?: Record<string, string>;
  /** Bookmark start: its name becomes the rendered span's id. */
  name?: string;
  /** Symbol element (<w:sym>): font name and character code. */
  font?: string;
  char?: number;
};

/** A numbering level, as docx-preview parses it from numbering.xml. */
export type ModelNumbering = {
  levelText?: string;
  rStyle?: Record<string, string>;
};

export type ModelStyle = {
  id?: string;
  basedOn?: string | null;
  paragraphProps?: { keepNext?: boolean; pageBreakBefore?: boolean };
  /** The default style for its target ("p" for paragraph styles). */
  isDefault?: boolean | null;
  target?: string | null;
  /** CSS docx-preview generates for the style, per target element. */
  styles?: { target?: string; values?: Record<string, string> }[];
};

/** The parts of the parsed WordDocument the fix-ups read. */
export type ParsedWord = {
  documentPart?: { body?: ModelNode & { props?: { type?: string } } };
  stylesPart?: { styles?: ModelStyle[] };
  parts?: { rootElement?: ModelNode }[];
  numberingPart?: { domNumberings?: ModelNumbering[] };
  /** autoHyphenation: true/false from w:val, null for a bare element (on). */
  settingsPart?: { settings?: { autoHyphenation?: boolean | null } };
};

/** Table rows Word repeats at the top of each page. */
export const HEADER_ROW_CLASS = "docx-header-row";
/** Paragraphs that must stay on the same page as the next block. */
export const KEEP_NEXT_CLASS = "docx-keep-next";
/** Id prefix of an empty marker placed on pages that start at one of Word's
 * saved (soft) page breaks, as opposed to a hard break or a new section. */
export const SOFT_BREAK_ID = "docx-soft-break-";

/** Placeholders filled with the page number / page count after pagination. */
export const PAGE_FIELD_CLASS = "docx-field-page";
export const NUMPAGES_FIELD_CLASS = "docx-field-numpages";
/** Paragraphs with "at least" line spacing (see fixAtLeast). */
export const LINE_AT_LEAST_CLASS = "docx-line-at-least";

export function prepareWordModel(word: ParsedWord | undefined): void {
  if (!word) return;
  const body = word.documentPart?.body;
  for (const num of word.numberingPart?.domNumberings ?? []) mapDingbatNumbering(num);
  forceSectionPageBreaks(body);
  dropRedundantSavedBreaks(body, word.stylesPart?.styles);
  markSoftPageBreaks(body);
  const keepNextStyles = keepNextStyleIds(word.stylesPart?.styles ?? []);
  const hasAtLeast = fixAtLeastStyles(word.stylesPart?.styles ?? []);
  const roots = [body, ...(word.parts ?? []).map((p) => p.rootElement)];
  const seen = new Set<ModelNode>();
  for (const root of roots) {
    if (!root || seen.has(root)) continue;
    seen.add(root);
    walk(root, (node) => {
      if (node.type === "row" && isHeaderRow(node)) addClass(node, HEADER_ROW_CLASS);
      if (node.type === "paragraph") {
        if (node.keepNext ?? keepNextStyles.has(node.styleName ?? ""))
          addClass(node, KEEP_NEXT_CLASS);
        const own = node.cssStyle?.["line-height"];
        if (own ? fixAtLeast(node.cssStyle!) : hasAtLeast(node.styleName))
          addClass(node, LINE_AT_LEAST_CLASS);
        rewritePageFields(node);
      }
      if (node.type === "symbol") mapDingbatSymbol(node);
    });
  }
}

/** Whether Word hyphenates this document automatically (off unless the
 * settings turn it on; docx-preview always lets the browser hyphenate). */
export function wordHyphenates(word: ParsedWord | undefined): boolean {
  const settings = word?.settingsPart?.settings;
  return !!settings && "autoHyphenation" in settings && settings.autoHyphenation !== false;
}

/** True when a row is flagged "repeat as header row" (absent → undefined). */
export function isHeaderRow(row: ModelNode): boolean {
  return row.isHeader === true || row.isHeader === null;
}

function walk(node: ModelNode, visit: (n: ModelNode) => void): void {
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
}

function addClass(node: ModelNode, cls: string): void {
  if (!node.className?.split(/\s+/).includes(cls)) {
    node.className = node.className ? `${node.className} ${cls}` : cls;
  }
}

/**
 * docx-preview only starts a new page at a section break when the page size
 * changes once Word's saved page breaks are enabled (a bug in its
 * `groupByPageBreaks`). In Word, every section break except "continuous"
 * starts a new page, so mark those explicitly with a page break at the end
 * of the paragraph that closes the section. (A page break renders nothing.)
 */
export function forceSectionPageBreaks(
  body: (ModelNode & { props?: { type?: string } }) | undefined,
): void {
  const ends = (body?.children ?? []).filter((b) => b.type === "paragraph" && b.sectionProps);
  ends.forEach((p, i) => {
    // A section's <w:type> says how *it* starts, so look at the next one.
    const next = i + 1 < ends.length ? ends[i + 1].sectionProps : body?.props;
    if (next?.type === "continuous") return;
    (p.children ??= []).push({ type: "run", children: [{ type: "break", break: "page" }] });
  });
}

/** Nodes that hold other inline content rather than being content. */
const INLINE_CONTAINERS = new Set(["run", "hyperlink", "smartTag", "inserted", "simpleField"]);
/** Inline nodes that put nothing on the page. */
const INVISIBLE_INLINE = new Set([
  "bookmarkStart",
  "bookmarkEnd",
  "complexField",
  "instruction",
  "commentRangeStart",
  "commentRangeEnd",
  "deleted",
  "deletedText",
]);

/**
 * Word saves `w:lastRenderedPageBreak` at the first run of every page it laid
 * out, including a page that a hard page break, a page-starting section break
 * or "page break before" had already begun. docx-preview breaks at both, so
 * each such pair leaves a page holding only an empty paragraph. Drop a saved
 * break that comes before any visible content since the last real break.
 * (Runs after `forceSectionPageBreaks`, so section ends read as page breaks.)
 */
export function dropRedundantSavedBreaks(
  body: ModelNode | undefined,
  styles: ModelStyle[] = [],
): void {
  // docx-preview reads "page break before" from the paragraph or its own style
  // only (not basedOn), so mirror that to know where it starts pages.
  const breakBeforeStyles = new Set(
    styles.filter((s) => s.id && s.paragraphProps?.pageBreakBefore).map((s) => s.id!),
  );
  let fresh = true; // nothing visible yet on the current page
  const visit = (node: ModelNode, parent: ModelNode[], i: number): number => {
    if (node.type === "break") {
      if (node.break === "page") fresh = true;
      else if (node.break === "lastRenderedPageBreak" && fresh) {
        parent.splice(i, 1);
        return i;
      } else if (node.break !== "lastRenderedPageBreak") fresh = false;
      return i + 1;
    }
    if (node.type === "text") {
      if (node.text) fresh = false;
      return i + 1;
    }
    if (INVISIBLE_INLINE.has(node.type ?? "")) return i + 1;
    if (INLINE_CONTAINERS.has(node.type ?? "")) {
      const kids = node.children ?? [];
      for (let j = 0; j < kids.length; ) j = visit(kids[j], kids, j);
      return i + 1;
    }
    fresh = false; // a drawing, symbol, tab, footnote reference, equation…
    return i + 1;
  };
  for (const block of body?.children ?? []) {
    if (block.type !== "paragraph") {
      fresh = false; // a table always shows something
      continue;
    }
    const p = block as ModelNode & { pageBreakBefore?: boolean };
    if (p.pageBreakBefore || breakBeforeStyles.has(p.styleName ?? "")) fresh = true;
    const kids = p.children ?? [];
    for (let j = 0; j < kids.length; ) j = visit(kids[j], kids, j);
  }
}

/**
 * Put an empty bookmark right after each saved page break
 * (`w:lastRenderedPageBreak`) in a top-level paragraph. docx-preview starts
 * a new page there and the bookmark lands at the top of it, which tells the
 * paginator that page began at a *soft* break: if the page before it runs
 * long (a substitute font is slightly wider), its overflow should flow into
 * that page rather than become a page of its own.
 */
export function markSoftPageBreaks(body: ModelNode | undefined): void {
  let n = 0;
  for (const block of body?.children ?? []) {
    if (block.type !== "paragraph") continue;
    for (const r of block.children ?? []) {
      const kids = r.children;
      if (!kids) continue;
      const i = kids.findIndex((k) => k.type === "break" && k.break === "lastRenderedPageBreak");
      if (i >= 0) kids.splice(i + 1, 0, { type: "bookmarkStart", name: `${SOFT_BREAK_ID}${n++}` });
    }
  }
}

const AT_LEAST_LINE = /^calc\(100% \+ ([\d.]+)pt\)$/;

/**
 * Word's "at least N pt" line spacing makes each line max(natural, N) tall;
 * docx-preview emits `calc(100% + N pt)`, i.e. natural + N, which nearly
 * doubles such lines. Set the paragraph's own line height to N (its strut
 * gives every line that minimum) and let its text keep its natural height
 * (a CSS rule on LINE_AT_LEAST_CLASS), so a line is as tall as the larger.
 * Returns whether `css` held such a value.
 */
export function fixAtLeast(css: Record<string, string>): boolean {
  const m = AT_LEAST_LINE.exec(css["line-height"] ?? "");
  if (!m) return false;
  css["line-height"] = `${m[1]}pt`;
  return true;
}

/**
 * Fix "at least" spacing in paragraph styles. Returns whether a paragraph
 * with the given style ends up with it: from the style, else its basedOn
 * chain, else the default paragraph style (docx-preview applies that one to
 * every paragraph as `.docx p`, so it fills in whatever the chain leaves).
 */
export function fixAtLeastStyles(styles: ModelStyle[]): (styleName?: string) => boolean {
  const byId = new Map(styles.filter((s) => s.id).map((s) => [s.id!, s]));
  const own = new Map<string, boolean>(); // only styles that set a line height
  for (const style of byId.values()) {
    for (const sub of style.styles ?? []) {
      if (sub.target !== "p" || !sub.values?.["line-height"]) continue;
      own.set(style.id!, fixAtLeast(sub.values));
    }
  }
  const chain = (id: string | null | undefined, depth = 0): boolean | undefined => {
    if (!id || depth > 20) return undefined;
    return own.get(id) ?? chain(byId.get(id)?.basedOn, depth + 1);
  };
  const fallback = styles.find((s) => s.isDefault && s.target === "p");
  const byDefault = chain(fallback?.id) ?? false;
  return (styleName) => chain(styleName) ?? byDefault;
}

/** Ids of paragraph styles that (directly or through basedOn) keep with next. */
export function keepNextStyleIds(styles: ModelStyle[]): Set<string> {
  const byId = new Map(styles.filter((s) => s.id).map((s) => [s.id!, s]));
  const resolve = (style: ModelStyle | undefined, depth = 0): boolean => {
    if (!style || depth > 20) return false;
    const own = style.paragraphProps?.keepNext;
    if (own !== undefined) return own;
    return resolve(style.basedOn ? byId.get(style.basedOn) : undefined, depth + 1);
  };
  return new Set([...byId.keys()].filter((id) => resolve(byId.get(id))));
}

const isFieldPart = (n: ModelNode) => n.type === "complexField" || n.type === "instruction";

/**
 * docx-preview hides a whole run once it contains any field marker, so text
 * sharing a run with a field ("Page " + PAGE in some generators) vanishes.
 * Split such runs so field markers and ordinary content live in separate
 * runs, each keeping the original run's formatting.
 */
export function splitFieldRuns(children: ModelNode[]): ModelNode[] {
  const out: ModelNode[] = [];
  for (const child of children) {
    const parts = child.children ?? [];
    if (child.type !== "run" || !parts.some(isFieldPart) || parts.every(isFieldPart)) {
      out.push(child);
      continue;
    }
    let group: ModelNode[] = [];
    let groupIsField = isFieldPart(parts[0]);
    const flush = () => {
      if (group.length) out.push({ ...child, children: group, fieldRun: groupIsField });
      group = [];
    };
    for (const part of parts) {
      if (isFieldPart(part) !== groupIsField) {
        flush();
        groupIsField = isFieldPart(part);
      }
      group.push(part);
    }
    flush();
  }
  return out;
}

/** "PAGE" / "NUMPAGES" (and SECTIONPAGES) field kind, from an instruction. */
export function pageFieldKind(instruction: string): "page" | "numpages" | null {
  const name = instruction.trim().split(/\s+/)[0]?.toUpperCase();
  if (name === "PAGE") return "page";
  if (name === "NUMPAGES" || name === "SECTIONPAGES") return "numpages";
  return null;
}

/**
 * Word stores each field's last result as ordinary text, so a PAGE field in a
 * footer (one shared part) would show the same number on every page. Replace
 * PAGE / NUMPAGES results with a placeholder run carrying a class, which the
 * renderer fills per page after pagination. Handles both complex fields
 * (fldChar begin/instrText/separate/end) and simple ones (fldSimple).
 */
export function rewritePageFields(paragraph: ModelNode): void {
  const children = splitFieldRuns(paragraph.children ?? []);
  const out: ModelNode[] = [];
  let state: "none" | "instr" | "result" = "none";
  let instr = "";
  let style: Record<string, string> | undefined;
  let kind: ReturnType<typeof pageFieldKind> = null;
  let placed = false;

  const placeholder = (k: "page" | "numpages", css?: Record<string, string>): ModelNode => ({
    type: "run",
    className: k === "page" ? PAGE_FIELD_CLASS : NUMPAGES_FIELD_CLASS,
    cssStyle: css ? { ...css } : undefined,
    children: [{ type: "text", text: "1" }],
  });

  for (const child of children) {
    if (child.type === "simpleField") {
      const k = pageFieldKind(child.instruction ?? "");
      out.push(k ? placeholder(k) : child);
      continue;
    }
    const isFieldRun = child.type === "run" && (child.children ?? []).some(isFieldPart);
    if (!isFieldRun) {
      if (state === "result" && kind) {
        // The cached result: swap the first result run for the placeholder
        // (keeping its formatting) and drop any further result runs.
        if (!placed && child.type === "run") {
          out.push(placeholder(kind, child.cssStyle));
          placed = true;
        }
        continue;
      }
      out.push(child);
      continue;
    }

    out.push(child); // field markers render nothing
    for (const part of child.children ?? []) {
      if (part.type === "instruction") {
        if (state === "instr") instr += part.text ?? "";
        continue;
      }
      if (part.type !== "complexField") continue;
      if (part.charType === "begin") {
        state = "instr";
        instr = "";
        style = child.cssStyle;
        kind = null;
        placed = false;
      } else if (part.charType === "separate" && state === "instr") {
        state = "result";
        kind = pageFieldKind(instr);
      } else if (part.charType === "end") {
        // No cached result (never updated): the field still needs a number.
        if (state === "instr") kind = pageFieldKind(instr);
        if (state !== "none" && kind && !placed) out.push(placeholder(kind, style));
        state = "none";
        kind = null;
      }
    }
  }
  paragraph.children = out;
}

// ---------------------------------------------------------------------------
// Dingbat fonts (Symbol, Wingdings, …)
// ---------------------------------------------------------------------------

const DINGBAT_TYPEFACES = ["Symbol", "Wingdings", "Wingdings 2", "Wingdings 3", "Webdings"];

/**
 * Word's stock bullet glyphs, mapped to look-alikes that common system fonts
 * actually contain. The exact Unicode equivalents (e.g. U+1F87A for the
 * Wingdings arrow) are missing from most fonts and would render as boxes,
 * and some (U+26AB) render as emoji.
 */
const BULLET_LOOKALIKES: Record<string, Record<number, string>> = {
  Symbol: { 0xb7: "\u2022" },
  Wingdings: {
    0x6c: "\u25cf", // ● filled circle
    0x6e: "\u25a0", // ■ filled square
    0x71: "\u2751", // ❑ shadowed box
    0x75: "\u25c6", // ◆ diamond
    0x76: "\u2756", // ❖ diamond-minus-x
    0xa1: "\u25cb", // ○ open circle
    0xa7: "\u25aa", // ▪ small square
    0xa8: "\u25fb", // ◻ open square
    0xd8: "\u27a2", // ➢ arrowhead
    0xe8: "\u2794", // ➔ arrow
    0xf0: "\u21e8", // ⇨ open arrow
    0xfb: "\u2717", // ✗ ballot x
    0xfc: "\u2713", // ✓ check
    0xfe: "\u2611", // ☑ checked box
  },
};

/** The dingbat typeface a CSS font-family value names, if any. */
export function dingbatTypeface(fontFamily: string | undefined): string | null {
  const first = fontFamily?.split(",")[0]?.replace(/["']/g, "").trim().toLowerCase();
  return DINGBAT_TYPEFACES.find((t) => t.toLowerCase() === first) ?? null;
}

/**
 * Re-encode text written in a dingbat font as real Unicode. Word stores
 * these glyphs as font-specific codes, often shifted into the private use
 * area (U+F0xx); without the font installed they show as empty boxes.
 * Level-text placeholders such as "%1" are left alone.
 */
export function dingbatToUnicode(text: string, typeface: string): string {
  let out = "";
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === "%" && /\d/.test(chars[i + 1] ?? "")) {
      out += ch + chars[++i];
      continue;
    }
    let cp = ch.codePointAt(0) ?? 0;
    if (cp >= 0xf000 && cp <= 0xf0ff) cp -= 0xf000;
    out += BULLET_LOOKALIKES[typeface]?.[cp] ?? dingbats.codePoint(typeface, cp)?.string ?? ch;
  }
  return out;
}

/** Bullets drawn in a dingbat font → Unicode bullets in the paragraph font. */
function mapDingbatNumbering(num: ModelNumbering): void {
  const face = dingbatTypeface(num.rStyle?.["font-family"]);
  if (!face || !num.levelText) return;
  num.levelText = dingbatToUnicode(num.levelText, face);
  delete num.rStyle!["font-family"];
}

/** <w:sym w:font="Wingdings" w:char="F0FC"/> → the Unicode character. */
function mapDingbatSymbol(node: ModelNode): void {
  const face = dingbatTypeface(node.font);
  if (!face || node.char === undefined) return;
  const mapped = dingbatToUnicode(String.fromCodePoint(node.char), face);
  const cp = mapped.codePointAt(0);
  if (cp !== undefined && mapped.length <= 2) {
    node.char = cp;
    node.font = undefined;
  }
}

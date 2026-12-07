/**
 * Word (.docx) → PDF that looks like the document does in Word.
 *
 * A .docx stores content and styles, not line or page positions, so every
 * viewer re-runs layout. Here the browser is the layout engine:
 *
 *   1. docx-preview turns the OOXML (styles, numbering, theme fonts, tables,
 *      images, headers/footers, footnotes) into one HTML <section> per page,
 *      sized to the document's own page size and margins. It honours the
 *      page-break positions Word saved (`w:lastRenderedPageBreak`), so a
 *      Word-saved file breaks where Word broke it.
 *   2. Office fonts are aliased to metric-compatible open fonts (Calibri →
 *      Carlito, …, see `docxLayout.ts`), so lines wrap where Word wraps them.
 *   3. Pages that still overflow (files not saved by Word carry no break
 *      hints) are split at block / table-row boundaries.
 *   4. Each page is rasterized with html2canvas-pro and overlaid with an
 *      invisible text layer built from the DOM's text positions, so search,
 *      selection, click-to-edit and redaction keep working.
 *
 * Everything runs in a hidden, script-less, same-origin iframe so the app's
 * CSS can't leak into the document (or vice versa).
 */
import {
  FALLBACK_FAMILY,
  assembleDocxPdf,
  classifyFace,
  fontAliasCss,
  groupWordsIntoRuns,
  orderRtlLines,
  SUBSTITUTE_FONT_ORIGIN,
  withFallbackFamily,
  type CapturedPage,
  type TextRunBox,
  type WordBox,
} from "./docxLayout";
import {
  HEADER_ROW_CLASS,
  KEEP_NEXT_CLASS,
  LINE_AT_LEAST_CLASS,
  NUMPAGES_FIELD_CLASS,
  PAGE_FIELD_CLASS,
  SOFT_BREAK_ID,
  prepareWordModel,
  wordHyphenates,
} from "./docxModel";

/**
 * Page raster resolution: 2× CSS px (192 dpi) keeps text crisp at high zoom;
 * past LONG_DOCUMENT_PAGES pages, 1.5× (144 dpi) roughly halves the file and
 * the capture time. JPEG quality 0.8 looked identical to 0.9 on text at 300%
 * zoom and is ~20% smaller (measured 2026-12: ~450–600 KB per text page at
 * 2×, ~300–400 KB at 1.5×).
 */
const CAPTURE_SCALE = 2;
const LONG_DOCUMENT_SCALE = 1.5;
const LONG_DOCUMENT_PAGES = 40;
const JPEG_QUALITY = 0.8;
/** Hard stop for runaway pagination. */
const MAX_PAGES = 2000;
/** How long to wait for substitute web fonts before laying out anyway. */
const FONT_TIMEOUT_MS = 8000;
/**
 * The layout frame renders markup and styles built from an untrusted file, so
 * it may load nothing from outside except our substitute fonts. Images and the
 * document's embedded fonts arrive as data: URLs (useBase64URL); a url() the
 * document smuggles into its styles or an external picture link is blocked
 * rather than fetched (no tracking pixels).
 */
const FRAME_CSP =
  "default-src 'none'; img-src data: blob:; " +
  `font-src data: blob: ${new URL(SUBSTITUTE_FONT_ORIGIN).origin}; ` +
  "style-src 'unsafe-inline'";

/** Room for the widest page (A3 landscape is ~1587px). */
const FRAME_WIDTH_PX = 2400;

export async function docxToPdf(file: File): Promise<Uint8Array> {
  const iframe = document.createElement("iframe");
  // Same-origin so we can measure and capture the DOM; no scripts allowed.
  iframe.setAttribute("sandbox", "allow-same-origin");
  iframe.style.cssText =
    "position:fixed;left:-99999px;top:0;border:0;visibility:hidden;" +
    `width:${FRAME_WIDTH_PX}px;height:${FRAME_WIDTH_PX}px;`;

  try {
    document.body.appendChild(iframe);
    const doc = await mountFrame(iframe);

    const { parseAsync, renderDocument } = await import("docx-preview");
    const options = {
      className: "docx",
      inWrapper: false,
      breakPages: true,
      // Reuse Word's own saved page breaks — the key to Word-identical pages.
      ignoreLastRenderedPageBreak: false,
      renderHeaders: true,
      renderFooters: true,
      renderFootnotes: true,
      renderEndnotes: true,
      renderComments: false,
      renderChanges: false,
      // data: URLs never taint the capture canvas and need no revoking.
      useBase64URL: true,
    };
    let word;
    try {
      word = await parseAsync(file, options);
    } catch (err) {
      const { repairDocx } = await import("./docxRepair");
      const repaired = await repairDocx(file).catch(() => null);
      if (!repaired) throw err;
      word = await parseAsync(repaired, options);
    }
    prepareWordModel(word);
    if (!wordHyphenates(word)) {
      // Outranks docx-preview's `.docx { hyphens: auto }`.
      const noHyphens = doc.createElement("style");
      noHyphens.textContent = "section.docx{hyphens:manual;}";
      doc.head.appendChild(noHyphens);
    }
    // Not renderAsync: it clears the containers, which would drop our font
    // aliases from <head>.
    for (const node of await renderDocument(word, options)) {
      (node.nodeName === "STYLE" ? doc.head : doc.body).appendChild(node);
    }
    addFallbackFamilies(doc);
    htmlizeVmlShapes(doc);

    // (Nodes docx-preview created in the parent realm fail an iframe-realm
    // instanceof check, so match on tag name.)
    const queue = Array.from(doc.body.children).filter(
      (el): el is HTMLElement => el.tagName === "SECTION",
    );
    if (queue.length === 0) throw new Error("The Word document has no pages.");
    for (const el of queue) el.remove();
    const charsIn = queue.reduce((n, section) => n + bodyChars(section), 0);
    const clipped: string[] = [];

    // Pass 1 — paginate. Only one page is attached at a time, which keeps
    // layout (and later html2canvas's per-capture DOM clone) small.
    const laidOut: { section: HTMLElement; heightPx: number }[] = [];
    while (queue.length > 0 && laidOut.length < MAX_PAGES) {
      const section = queue.shift()!;
      doc.body.appendChild(section);
      alignListMarkers(section, doc);
      await settle(doc, section);
      centerWideTables(section);
      const heightPx = pageHeightPx(section, doc);
      const rest = splitOverflow(section, heightPx);
      if (rest) {
        // Word's saved break after this page assumed Word's own line
        // lengths; with a slightly wider substitute font the overflow
        // belongs at the top of that page, not on a short page of its own.
        if (queue[0] && startsAtSoftBreak(queue[0])) mergeInto(rest, queue[0]);
        else queue.unshift(rest);
      }
      if (section.getBoundingClientRect().height - heightPx > 1) {
        // Word drops the space after the last paragraph on a page; here it
        // would push the footer down.
        const last = section.querySelector(":scope > article:last-of-type")?.lastElementChild;
        if (last) (last as HTMLElement).style.marginBottom = "0px";
      }
      const cut = clippedContent(section, heightPx);
      if (cut) clipped.push(`page ${laidOut.length + 1} (${cut})`);
      section.style.height = `${heightPx}px`;
      laidOut.push({ section, heightPx });
      section.remove();
    }

    const charsOut = laidOut.reduce((n, { section }) => n + bodyChars(section), 0);
    if (clipped.length > 0 || charsOut !== charsIn || queue.length > 0) {
      console.warn(
        `Word layout: ${charsIn} → ${charsOut} body characters` +
          (queue.length > 0 ? `, stopped at ${MAX_PAGES} pages` : "") +
          (clipped.length > 0 ? `; clipped: ${clipped.join(", ")}` : ""),
      );
    }

    // Pass 2 — number the pages, then capture each one.
    const { default: html2canvas } = await import("html2canvas-pro");
    const pages: CapturedPage[] = [];
    const scale = laidOut.length > LONG_DOCUMENT_PAGES ? LONG_DOCUMENT_SCALE : CAPTURE_SCALE;
    for (const [i, { section, heightPx }] of laidOut.entries()) {
      fillPageFields(section, i + 1, laidOut.length);
      doc.body.appendChild(section);
      await settle(doc, section);
      const widthPx = section.getBoundingClientRect().width;
      iframe.style.height = `${Math.max(heightPx, FRAME_WIDTH_PX)}px`;

      const runs = collectTextRuns(section, doc);
      // Draw onto a canvas owned by the frame: canvas text resolves font
      // names in its own document, and only the frame has the Office-font
      // aliases and the document's embedded fonts.
      const target = doc.createElement("canvas");
      target.width = Math.round(widthPx * scale);
      target.height = Math.round(heightPx * scale);
      const canvas = await html2canvas(section, {
        canvas: target,
        scale,
        backgroundColor: "#ffffff",
        logging: false,
        useCORS: true,
        width: widthPx,
        height: heightPx,
        windowWidth: FRAME_WIDTH_PX,
      });
      pages.push({ widthPx, heightPx, image: await canvasToImage(canvas), runs });
      section.remove();
    }
    return await assembleDocxPdf(pages);
  } finally {
    iframe.remove();
  }
}

async function mountFrame(iframe: HTMLIFrameElement): Promise<Document> {
  await new Promise<void>((resolve, reject) => {
    iframe.onload = () => resolve();
    iframe.onerror = () => reject(new Error("Could not prepare the Word layout frame."));
    iframe.srcdoc =
      "<!doctype html><html><head><meta charset='utf-8'>" +
      `<meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}">` +
      "</head><body></body></html>";
  });
  const doc = iframe.contentDocument;
  if (!doc?.body) throw new Error("Could not prepare the Word layout frame.");
  const style = doc.createElement("style");
  style.textContent =
    `${fontAliasCss()}\n` +
    `html,body{margin:0;padding:0;background:#fff;}` +
    `body{font-family:"${FALLBACK_FAMILY}";-webkit-font-smoothing:antialiased;}` +
    // See alignListMarkers. An inline-block inherits the paragraph's negative
    // text-indent, which would shift the marker left a second time.
    `p[class*="docx-num-"]::before{display:inline-block;min-width:var(--docx-hang,0);text-indent:0;}` +
    // See fixAtLeast in docxModel.
    `.${LINE_AT_LEAST_CLASS} *{line-height:normal;}`;
  doc.head.appendChild(style);
  return doc;
}

/**
 * docx-preview emits the document's font names with no fallback, so an
 * unknown font would drop to the browser's default serif. Append a Word-like
 * sans fallback to every font-family declaration (style sheets and inline).
 */
function addFallbackFamilies(doc: Document): void {
  const patch = (style: CSSStyleDeclaration) => {
    if (style.fontFamily) style.fontFamily = withFallbackFamily(style.fontFamily);
  };
  const visit = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if ("style" in rule && !rule.cssText.startsWith("@font-face")) {
        patch((rule as CSSStyleRule).style);
      }
      if ("cssRules" in rule) visit((rule as CSSGroupingRule).cssRules);
    }
  };
  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      visit(sheet.cssRules);
    } catch {
      /* cross-origin sheet: nothing of ours */
    }
  }
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>("[style*='font-family']"))) {
    patch(el.style);
  }
}

/** A VML colour as docx-preview writes it ("#156082 [3204]", "white [3201]",
 * "null"), as CSS — or null for none. */
function vmlColor(value: string | null): string | null {
  const color = value?.replace(/\s*\[\d+\]\s*$/, "").trim();
  return color && color !== "null" && color !== "none" ? color : null;
}

/**
 * docx-preview draws Word's VML shapes and text boxes as SVG with the text in
 * a foreignObject — nested inside the <rect>/<ellipse> for shapes (where it
 * never lays out) and with fills like "#156082 [3204]" (not a colour). And
 * html2canvas can't paint foreignObject text with the document's fonts. So
 * turn each filled or text-bearing rectangle, ellipse or text box into a
 * positioned HTML box (fill, outline and text); other SVG only gets its
 * colours fixed.
 */
function htmlizeVmlShapes(doc: Document): void {
  for (const svg of Array.from(doc.querySelectorAll("section.docx svg"))) {
    const shape = svg.children.length === 1 ? svg.children[0] : null;
    const kind = shape?.tagName.toLowerCase();
    const text = shape?.querySelector(":scope > foreignObject");
    const fill = vmlColor(shape?.getAttribute("fill") ?? null);
    if (!shape || !(kind === "rect" || kind === "ellipse" || (kind === "g" && text))) {
      for (const el of Array.from(svg.querySelectorAll("[fill],[stroke]"))) {
        for (const attr of ["fill", "stroke"]) {
          const value = el.getAttribute(attr);
          if (value === null) continue;
          const color = vmlColor(value);
          if (color) el.setAttribute(attr, color);
          else el.removeAttribute(attr);
        }
      }
      continue;
    }
    if (!text && !fill) continue;
    const box = doc.createElement("div");
    box.setAttribute("style", svg.getAttribute("style") ?? "");
    for (const dim of ["width", "height"] as const) {
      const attr = svg.getAttribute(dim);
      if (!box.style[dim] && attr) box.style[dim] = /^[\d.]+$/.test(attr) ? `${attr}px` : attr;
    }
    box.style.boxSizing = "border-box";
    // Word's default text box inset: 0.1" left and right, 0.05" top and bottom.
    if (text) box.style.padding = "3.6pt 7.2pt";
    // A horizontal rule (o:hr) is written with zero width: it spans the line.
    if (Number.parseFloat(box.style.width) === 0) box.style.width = "100%";
    if (fill) box.style.backgroundColor = fill;
    const stroke = vmlColor(shape.getAttribute("stroke"));
    if (stroke) box.style.border = `${shape.getAttribute("stroke-width") ?? "1px"} solid ${stroke}`;
    if (kind === "ellipse") {
      box.style.borderRadius = "50%";
      box.style.display = "flex";
      box.style.flexDirection = "column";
      box.style.justifyContent = "center";
    }
    if (text) box.append(...Array.from(text.childNodes));
    svg.replaceWith(box);
  }
}

/**
 * Word separates a list marker from its text with a tab, which lands on the
 * hanging indent; docx-preview emits no tab for the default suffix, so the
 * text hugs the bullet. Widen each marker to the paragraph's hanging indent
 * (a negative text-indent) so the text starts where Word puts it. Lists with
 * an explicit space suffix are left alone.
 */
function alignListMarkers(section: HTMLElement, doc: Document): void {
  const view = doc.defaultView!;
  for (const p of Array.from(section.querySelectorAll<HTMLElement>('p[class*="docx-num-"]'))) {
    if (p.style.getPropertyValue("--docx-hang")) continue;
    const marker = view.getComputedStyle(p, "::before").content;
    if (marker.endsWith('\u00a0"')) continue;
    const hang = -Number.parseFloat(view.getComputedStyle(p).textIndent);
    if (hang > 0) p.style.setProperty("--docx-hang", `${hang}px`);
  }
}

/**
 * Word centers a centered table on the text column even when it is wider,
 * so it spills into both margins; CSS auto margins left-align an overflowing
 * block, pushing it off the right edge of the page.
 */
function centerWideTables(section: HTMLElement): void {
  for (const table of Array.from(
    section.querySelectorAll<HTMLElement>(":scope > article > table"),
  )) {
    if (table.style.marginLeft !== "auto" || table.style.marginRight !== "auto") continue;
    const over =
      table.getBoundingClientRect().width - table.parentElement!.getBoundingClientRect().width;
    if (over > 0.5) table.style.marginLeft = `${-over / 2}px`;
  }
}

/** Write the page number / page count into the page's field placeholders. */
function fillPageFields(section: HTMLElement, page: number, total: number): void {
  for (const el of Array.from(section.getElementsByClassName(PAGE_FIELD_CLASS))) {
    el.textContent = String(page);
  }
  for (const el of Array.from(section.getElementsByClassName(NUMPAGES_FIELD_CLASS))) {
    el.textContent = String(total);
  }
}

/** Wait for the page's fonts and images, so measurements are final. */
async function settle(doc: Document, section: HTMLElement): Promise<void> {
  void section.offsetHeight; // trigger layout so used fonts start loading
  await Promise.all(
    Array.from(section.querySelectorAll("img")).map((img) => img.decode().catch(() => undefined)),
  );
  await Promise.race([
    doc.fonts.ready.catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, FONT_TIMEOUT_MS)),
  ]);
}

/** The Word page height in px (docx-preview sets it as the section's min-height). */
function pageHeightPx(section: HTMLElement, doc: Document): number {
  const minH = Number.parseFloat(doc.defaultView!.getComputedStyle(section).minHeight);
  if (Number.isFinite(minH) && minH > 0) return minH;
  // No page size in the file: assume US Letter proportions.
  return (section.getBoundingClientRect().width * 11) / 8.5;
}

/**
 * If the page's content is taller than the page, move the blocks that don't
 * fit into a new page (a shallow clone of this one, with the same header and
 * footer) and return it. Tables split between rows. A single block taller
 * than a page can't be split here and is clipped.
 */
function splitOverflow(section: HTMLElement, pageHeight: number): HTMLElement | null {
  const overflow = section.getBoundingClientRect().height - pageHeight;
  if (overflow <= 1) return null;

  const articles = Array.from(section.children).filter((c) => c.tagName === "ARTICLE");
  const last = articles[articles.length - 1];
  if (!last) return null;
  const limit = last.getBoundingClientRect().bottom - overflow;

  for (let a = 0; a < articles.length; a++) {
    const blocks = Array.from(articles[a].children);
    for (let b = 0; b < blocks.length; b++) {
      const block = blocks[b];
      if (block.getBoundingClientRect().bottom <= limit + 0.5) continue;

      const tail = block.tagName === "TABLE" ? splitTable(block as HTMLTableElement, limit) : null;
      let moved: Element[];
      if (tail) {
        moved = [tail, ...blocks.slice(b + 1)];
      } else {
        // Word keeps a "keep with next" paragraph (e.g. a heading) on the
        // same page as what follows, so carry those along — unless that
        // would empty the page.
        let from = b;
        while (from > 0 && blocks[from - 1].classList.contains(KEEP_NEXT_CLASS)) from--;
        if (a === 0 && from === 0) from = b;
        // A lone block taller than the page can't be helped by moving it.
        if (a === 0 && from === 0) return null;
        moved = blocks.slice(from);
      }

      const next = section.cloneNode(false) as HTMLElement;
      next.style.height = "";
      const header = section.querySelector(":scope > header");
      if (header) next.appendChild(header.cloneNode(true));
      const article = articles[a].cloneNode(false) as HTMLElement;
      for (const el of moved) article.appendChild(el);
      next.appendChild(article);
      for (const later of articles.slice(a + 1)) next.appendChild(later);
      const footer = section.querySelector(":scope > footer");
      if (footer) next.appendChild(footer.cloneNode(true));
      return next;
    }
  }
  return null;
}

/** The first block (or the footer) cut off by the bottom of the page, for
 * diagnostics; null when everything shows. Content may still run into the
 * bottom margin, as it can in Word. */
function clippedContent(section: HTMLElement, pageHeight: number): string | null {
  const bottom = section.getBoundingClientRect().top + pageHeight + 1;
  const blocks = Array.from(section.querySelectorAll(":scope > article > *, :scope > footer"));
  for (const block of blocks) {
    const box = block.getBoundingClientRect();
    if (box.height > 0 && box.bottom > bottom) {
      const text = (block.textContent ?? "").trim().slice(0, 24);
      return `${block.tagName.toLowerCase()} ${Math.round(box.height)}px "${text}"`;
    }
  }
  return null;
}

/** Visible characters in the page's body (not its header and footer, nor
 * table header rows, which repeat on every page a table spans) — pagination
 * must neither lose nor duplicate any. */
function bodyChars(section: HTMLElement): number {
  let n = 0;
  for (const article of Array.from(section.querySelectorAll(":scope > article"))) {
    n += (article.textContent ?? "").replace(/\s+/g, "").length;
    for (const row of Array.from(article.getElementsByClassName(HEADER_ROW_CLASS))) {
      n -= (row.textContent ?? "").replace(/\s+/g, "").length;
    }
  }
  return n;
}

/** True when the page's first block carries the saved-break marker. */
function startsAtSoftBreak(section: HTMLElement): boolean {
  const first = section.querySelector(":scope > article")?.firstElementChild;
  return !!first?.querySelector(`[id^="${SOFT_BREAK_ID}"]`);
}

/** Prepend the overflow page's content to the next page (both rendered from
 * the same section; the next page keeps its own header and footer). */
function mergeInto(overflow: HTMLElement, next: HTMLElement): void {
  const moved = Array.from(overflow.children).filter((c) => c.tagName === "ARTICLE");
  const target = next.querySelector(":scope > article");
  if (!target) return;
  if (moved.length === 1) {
    target.prepend(...Array.from(moved[0].childNodes));
  } else {
    for (const article of moved) target.before(article);
  }
}

/** Move the rows that end below `limit` into a copy of the table (repeating
 * its header rows, as Word does). The row that crosses the limit is split
 * between its paragraphs, as Word does by default, so a tall row doesn't
 * leave the rest of the page empty. Returns the copy, or null when no body
 * content fits on this page. */
function splitTable(table: HTMLTableElement, limit: number): HTMLTableElement | null {
  const rows = Array.from(table.rows);
  let headers = 0;
  while (headers < rows.length && rows[headers].classList.contains(HEADER_ROW_CLASS)) headers++;
  const cut = rows.findIndex((r) => r.getBoundingClientRect().bottom > limit + 0.5);
  if (cut < headers) return null;
  const rest = splitRow(rows, cut, limit);
  if (!rest && cut === headers) return null;
  const copy = table.cloneNode(false) as HTMLTableElement;
  const cols = table.querySelector(":scope > colgroup");
  if (cols) copy.appendChild(cols.cloneNode(true));
  for (const row of rows.slice(0, headers)) copy.appendChild(row.cloneNode(true));
  if (rest) copy.appendChild(rest);
  for (const row of rows.slice(rest ? cut + 1 : cut)) copy.appendChild(row);
  return copy;
}

/**
 * Split `rows[cut]` at `limit`: each cell keeps the blocks that end above it
 * and the rest go to the same cell of a new row, which is returned. Null when
 * nothing would stay (or nothing move), or when a vertically merged cell
 * spans the row — splitting that would misalign the columns. (docx-preview
 * doesn't parse "don't split row", so every row is treated as splittable,
 * which is Word's default.)
 */
function splitRow(
  rows: HTMLTableRowElement[],
  cut: number,
  limit: number,
): HTMLTableRowElement | null {
  for (let i = 0; i <= cut; i++) {
    for (const cell of Array.from(rows[i].cells)) {
      if (cell.rowSpan > 1 && i + cell.rowSpan > cut) return null;
    }
  }
  const row = rows[cut];
  const cells = Array.from(row.cells);
  const splits = cells.map((cell) => {
    const blocks = Array.from(cell.children);
    const at = blocks.findIndex((b) => b.getBoundingClientRect().bottom > limit + 0.5);
    return at < 0 ? blocks.length : at;
  });
  const stays = splits.some((at) => at > 0);
  const moves = cells.some((cell, i) => splits[i] < cell.children.length);
  if (!stays || !moves) return null;
  const tail = row.cloneNode(false) as HTMLTableRowElement;
  cells.forEach((cell, i) => {
    // As at the bottom of a page, Word drops the space after the last line.
    const lastKept = cell.children[splits[i] - 1] as HTMLElement | undefined;
    if (lastKept && splits[i] < cell.children.length) lastKept.style.marginBottom = "0px";
    const part = cell.cloneNode(false) as HTMLTableCellElement;
    for (const block of Array.from(cell.children).slice(splits[i])) part.appendChild(block);
    tail.appendChild(part);
  });
  return tail;
}

/** Every visible line of text on the page, positioned relative to the page. */
function collectTextRuns(section: HTMLElement, doc: Document): TextRunBox[] {
  const view = doc.defaultView!;
  const origin = section.getBoundingClientRect();
  const runs: TextRunBox[] = [];
  const range = doc.createRange();
  const walker = doc.createTreeWalker(section, NodeFilter.SHOW_TEXT);

  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const raw = node.data;
    if (!raw.trim()) continue;
    const el = node.parentElement;
    if (!el) continue;
    const cs = view.getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none") continue;
    const fontSize = Number.parseFloat(cs.fontSize);
    if (!(fontSize > 0)) continue;
    const data = cs.textTransform === "uppercase" ? raw.toUpperCase() : raw;
    const sameLength = data.length === raw.length;

    const words: WordBox[] = [];
    for (const m of raw.matchAll(/\S+/g)) {
      const start = m.index;
      const end = start + m[0].length;
      range.setStart(node, start);
      range.setEnd(node, end);
      const rect = range.getClientRects()[0];
      if (!rect || rect.width <= 0 || rect.height <= 0) continue;
      words.push({
        start,
        end,
        left: rect.left - origin.left,
        top: rect.top - origin.top,
        right: rect.right - origin.left,
        bottom: rect.bottom - origin.top,
      });
    }
    if (words.length === 0) continue;
    const face = classifyFace(cs.fontFamily, cs.fontWeight, cs.fontStyle);
    runs.push(...groupWordsIntoRuns(sameLength ? data : raw, words, fontSize, face));
  }
  range.detach();
  return orderRtlLines(runs);
}

async function canvasToImage(canvas: HTMLCanvasElement): Promise<CapturedPage["image"]> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
  );
  if (!blob) throw new Error("Could not encode a page image.");
  // The spec lets a browser ignore the requested type and return PNG.
  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    type: blob.type === "image/png" ? "png" : "jpeg",
  };
}

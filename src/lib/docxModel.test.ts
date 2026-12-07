import { expect, test } from "vite-plus/test";
import {
  HEADER_ROW_CLASS,
  KEEP_NEXT_CLASS,
  LINE_AT_LEAST_CLASS,
  NUMPAGES_FIELD_CLASS,
  PAGE_FIELD_CLASS,
  dingbatToUnicode,
  dingbatTypeface,
  dropRedundantSavedBreaks,
  fixAtLeast,
  fixAtLeastStyles,
  forceSectionPageBreaks,
  isHeaderRow,
  keepNextStyleIds,
  pageFieldKind,
  prepareWordModel,
  rewritePageFields,
  splitFieldRuns,
  wordHyphenates,
  type ModelNode,
  type ParsedWord,
} from "./docxModel";

const text = (t: string): ModelNode => ({ type: "text", text: t });
const run = (...children: ModelNode[]): ModelNode => ({ type: "run", children });
const marker = (charType: string): ModelNode => ({ type: "complexField", charType });
const instr = (t: string): ModelNode => ({ type: "instruction", text: t });
const fieldRun = (...children: ModelNode[]): ModelNode => ({ ...run(...children), fieldRun: true });

/** Text of a paragraph's rendered runs, with field placeholders shown as {page}. */
function rendered(p: ModelNode): string {
  return (p.children ?? [])
    .filter((c) => !c.fieldRun)
    .map((c) =>
      c.className === PAGE_FIELD_CLASS
        ? "{page}"
        : c.className === NUMPAGES_FIELD_CLASS
          ? "{pages}"
          : (c.children ?? []).map((t) => t.text ?? "").join(""),
    )
    .join("");
}

test("forceSectionPageBreaks breaks after every section except before a continuous one", () => {
  const s1: ModelNode = { type: "paragraph", sectionProps: {}, children: [] };
  const s2: ModelNode = { type: "paragraph", sectionProps: { type: "continuous" }, children: [] };
  const body = { children: [s1, { type: "paragraph" }, s2], props: { type: "nextPage" } };
  forceSectionPageBreaks(body);
  // s1 is followed by a continuous section: no break.
  expect(s1.children).toEqual([]);
  // s2 is followed by the body's final (nextPage) section: break.
  expect(s2.children).toEqual([{ type: "run", children: [{ type: "break", break: "page" }] }]);
});

test("keepNextStyleIds follows basedOn and lets a style switch keep-next off", () => {
  const ids = keepNextStyleIds([
    { id: "Normal" },
    { id: "Heading1", basedOn: "Normal", paragraphProps: { keepNext: true } },
    { id: "Heading2", basedOn: "Heading1" },
    { id: "Plain", basedOn: "Heading1", paragraphProps: { keepNext: false } },
  ]);
  expect([...ids].sort()).toEqual(["Heading1", "Heading2"]);
});

test("isHeaderRow treats a bare <w:tblHeader/> (parsed as null) as true", () => {
  expect(isHeaderRow({ type: "row", isHeader: null })).toBe(true);
  expect(isHeaderRow({ type: "row", isHeader: true })).toBe(true);
  expect(isHeaderRow({ type: "row", isHeader: false })).toBe(false);
  expect(isHeaderRow({ type: "row" })).toBe(false);
});

test("pageFieldKind recognises PAGE and NUMPAGES but not PAGEREF", () => {
  expect(pageFieldKind(" PAGE   \\* MERGEFORMAT ")).toBe("page");
  expect(pageFieldKind("NUMPAGES")).toBe("numpages");
  expect(pageFieldKind("SECTIONPAGES")).toBe("numpages");
  expect(pageFieldKind("PAGEREF _Toc1 \\h")).toBeNull();
  expect(pageFieldKind("DATE")).toBeNull();
});

test("rewritePageFields swaps Word's cached PAGE result for a placeholder", () => {
  // "Page <PAGE>1</PAGE> of <NUMPAGES>9</NUMPAGES>", as Word writes it.
  const p: ModelNode = {
    type: "paragraph",
    children: [
      run(text("Page ")),
      fieldRun(marker("begin")),
      fieldRun(instr(" PAGE ")),
      fieldRun(marker("separate")),
      run(text("1")),
      fieldRun(marker("end")),
      run(text(" of ")),
      fieldRun(marker("begin")),
      fieldRun(instr("NUMPAGES")),
      fieldRun(marker("separate")),
      run(text("9")),
      fieldRun(marker("end")),
    ],
  };
  rewritePageFields(p);
  expect(rendered(p)).toBe("Page {page} of {pages}");
});

test("rewritePageFields adds a placeholder for a field with no cached result", () => {
  const p: ModelNode = {
    type: "paragraph",
    children: [fieldRun(marker("begin"), instr("PAGE"), marker("end"))],
  };
  rewritePageFields(p);
  expect(rendered(p)).toBe("{page}");
});

test("rewritePageFields keeps text that shares a run with the field markers", () => {
  // The `docx` npm package packs text and the whole field into one run,
  // which docx-preview would hide entirely.
  const p: ModelNode = {
    type: "paragraph",
    children: [
      fieldRun(text("Page "), marker("begin"), instr("PAGE"), marker("separate"), marker("end")),
    ],
  };
  rewritePageFields(p);
  expect(rendered(p)).toBe("Page {page}");
});

test("rewritePageFields leaves other fields' results alone and handles fldSimple", () => {
  const p: ModelNode = {
    type: "paragraph",
    children: [
      fieldRun(marker("begin"), instr("DATE")),
      fieldRun(marker("separate")),
      run(text("1 Jan")),
      fieldRun(marker("end")),
      run(text(" / ")),
      { type: "simpleField", instruction: "PAGE" },
    ],
  };
  rewritePageFields(p);
  expect(rendered(p)).toBe("1 Jan / {page}");
});

test("splitFieldRuns separates field markers from ordinary run content", () => {
  const out = splitFieldRuns([fieldRun(text("A"), marker("begin"), instr("PAGE"), text("B"))]);
  expect(out.map((r) => [r.fieldRun, r.children!.map((c) => c.type)])).toEqual([
    [false, ["text"]],
    [true, ["complexField", "instruction"]],
    [false, ["text"]],
  ]);
});

test("dingbatToUnicode maps Word's private-use bullets to common glyphs", () => {
  expect(dingbatTypeface("Symbol")).toBe("Symbol");
  expect(dingbatTypeface("'Wingdings 2', serif")).toBe("Wingdings 2");
  expect(dingbatTypeface("Calibri")).toBeNull();
  expect(dingbatToUnicode("", "Symbol")).toBe("•");
  expect(dingbatToUnicode("", "Wingdings")).toBe("▪");
  expect(dingbatToUnicode("", "Wingdings")).toBe("✓");
  // Level-text placeholders survive.
  expect(dingbatToUnicode("%1", "Symbol")).toBe("%1•");
});

test("prepareWordModel marks header rows, keep-next paragraphs, bullets and symbols", () => {
  const row: ModelNode = { type: "row", isHeader: null, children: [] };
  const heading: ModelNode = { type: "paragraph", styleName: "Heading1", children: [] };
  const sym: ModelNode = { type: "symbol", font: "Wingdings", char: 0xf0fc };
  const footerPara: ModelNode = {
    type: "paragraph",
    children: [{ type: "simpleField", instruction: "PAGE" }],
  };
  const bullet = { levelText: "", rStyle: { "font-family": "Symbol", color: "red" } };
  const word: ParsedWord = {
    documentPart: {
      body: {
        children: [
          heading,
          { type: "table", children: [row] },
          { type: "paragraph", children: [run(sym)] },
        ],
      },
    },
    stylesPart: { styles: [{ id: "Heading1", paragraphProps: { keepNext: true } }] },
    parts: [{ rootElement: { type: "footer", children: [footerPara] } }],
    numberingPart: { domNumberings: [bullet] },
  };
  prepareWordModel(word);
  expect(row.className).toBe(HEADER_ROW_CLASS);
  expect(heading.className).toBe(KEEP_NEXT_CLASS);
  expect(sym).toMatchObject({ char: 0x2713, font: undefined });
  expect(footerPara.children![0].className).toBe(PAGE_FIELD_CLASS);
  expect(bullet).toEqual({ levelText: "•", rStyle: { color: "red" } });
});

const para = (...children: ModelNode[]): ModelNode => ({ type: "paragraph", children });
const brk = (kind: string): ModelNode => ({ type: "break", break: kind });
const savedBreaks = (body: ModelNode) =>
  (body.children ?? []).map(
    (p) =>
      (p.children ?? [])
        .flatMap((r) => r.children ?? [])
        .filter((k) => k.break === "lastRenderedPageBreak").length,
  );

test("dropRedundantSavedBreaks drops a saved break that repeats a real page break", () => {
  const body: ModelNode = {
    children: [
      para(run(brk("lastRenderedPageBreak"), text("first page"))), // document start: redundant
      para(run(text("end of page 1"))),
      para(run(brk("page"))),
      para(), // an empty paragraph shows nothing
      para(run(brk("lastRenderedPageBreak"), text("page 2"))), // repeats the hard break
      para(run(text("more")), run(brk("lastRenderedPageBreak"), text("page 3"))), // a real soft break
      { ...para(run(brk("lastRenderedPageBreak"), text("page 4"))), styleName: "Chapter" },
    ],
  };
  dropRedundantSavedBreaks(body, [{ id: "Chapter", paragraphProps: { pageBreakBefore: true } }]);
  expect(savedBreaks(body)).toEqual([0, 0, 0, 0, 0, 1, 0]);
});

test("dropRedundantSavedBreaks keeps a saved break after a table or drawing", () => {
  const body: ModelNode = {
    children: [
      para(run(brk("page"))),
      { type: "table", children: [] },
      para(run(brk("lastRenderedPageBreak"), text("after table"))),
      para(run(brk("page"))),
      para(run({ type: "drawing", children: [] })),
      para(run(brk("lastRenderedPageBreak"), text("after drawing"))),
    ],
  };
  dropRedundantSavedBreaks(body);
  expect(savedBreaks(body)).toEqual([0, 0, 1, 0, 0, 1]);
});

test("fixAtLeast turns docx-preview's natural+N into a minimum of N", () => {
  const css = { "line-height": "calc(100% + 12.5pt)" };
  expect(fixAtLeast(css)).toBe(true);
  expect(css["line-height"]).toBe("12.5pt");
  const exact = { "line-height": "14pt" };
  expect(fixAtLeast(exact)).toBe(false);
  expect(exact["line-height"]).toBe("14pt");
});

test("fixAtLeastStyles resolves through basedOn, then the default paragraph style", () => {
  const p = (values: Record<string, string>) => [{ target: "p", values }];
  const styles = [
    {
      id: "Normal",
      isDefault: true,
      target: "p",
      styles: p({ "line-height": "calc(100% + 12pt)" }),
    },
    { id: "Body", basedOn: "Normal", styles: p({ "text-align": "justify" }) },
    { id: "Tight", basedOn: "Normal", styles: p({ "line-height": "1.00" }) },
    { id: "TightChild", basedOn: "Tight", styles: [] },
  ];
  const has = fixAtLeastStyles(styles);
  expect(styles[0].styles[0].values["line-height"]).toBe("12pt");
  expect(has("Normal")).toBe(true);
  expect(has("Body")).toBe(true); // sets no line height: Normal's applies
  expect(has("Tight")).toBe(false);
  expect(has("TightChild")).toBe(false);
  expect(has(undefined)).toBe(true); // no style: the default applies
  expect(has("Unknown")).toBe(true);
});

test("prepareWordModel marks at-least paragraphs, own spacing first", () => {
  const plain = para(run(text("a")));
  const ownExact: ModelNode = { ...para(run(text("b"))), cssStyle: { "line-height": "14pt" } };
  const ownAtLeast: ModelNode = {
    ...para(run(text("c"))),
    cssStyle: { "line-height": "calc(100% + 10pt)" },
  };
  const word: ParsedWord = {
    documentPart: { body: { children: [plain, ownExact, ownAtLeast] } },
    stylesPart: {
      styles: [
        {
          id: "Normal",
          isDefault: true,
          target: "p",
          styles: [{ target: "p", values: { "line-height": "calc(100% + 12pt)" } }],
        },
      ],
    },
  };
  prepareWordModel(word);
  expect(plain.className).toBe(LINE_AT_LEAST_CLASS);
  expect(ownExact.className).toBeUndefined();
  expect(ownAtLeast.className).toBe(LINE_AT_LEAST_CLASS);
  expect(ownAtLeast.cssStyle!["line-height"]).toBe("10pt");
});

test("wordHyphenates only when the settings turn it on", () => {
  expect(wordHyphenates({})).toBe(false);
  expect(wordHyphenates({ settingsPart: { settings: {} } })).toBe(false);
  expect(wordHyphenates({ settingsPart: { settings: { autoHyphenation: false } } })).toBe(false);
  expect(wordHyphenates({ settingsPart: { settings: { autoHyphenation: true } } })).toBe(true);
  // A bare <w:autoHyphenation/> parses as null and means on.
  expect(wordHyphenates({ settingsPart: { settings: { autoHyphenation: null } } })).toBe(true);
});

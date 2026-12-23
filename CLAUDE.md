# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A fully client-side PDF editor (React 19 + TypeScript, Vite+, Zustand). No backend — every feature (rendering, editing, OCR, conversion, export) runs in the browser. Deployed to GitHub Pages under `base: /pdf-editor/`.

## Commands

This project uses **Vite+** (`vp`), a unified toolchain wrapping Vite/Vitest/Oxlint/Oxfmt — see AGENTS.md for the full command reference. Never invoke pnpm/npx/vitest/oxlint directly; the package.json scripts wrap `vp`.

```bash
pnpm dev                          # dev server (predev copies pdfjs WASM into public/wasm/)
pnpm build                        # tsc && vp build
pnpm lint                         # oxlint (type-aware) — vp check runs format+lint+tsc
pnpm format
pnpm test                         # Vitest unit tests
pnpm test src/lib/richText.test.ts   # single test file
pnpm test:e2e                     # Playwright smoke tests (e2e/, Chromium, boots real dev server)
```

Unit tests live next to their modules (`src/lib/*.test.ts`); the e2e specs in `e2e/` are excluded from Vitest and only run via Playwright.

## Architecture

### Document model: everything is an edit object in the Zustand store

`src/store/useEditorStore.ts` is the single source of truth: the loaded PDF bytes, the `PdfEdit` discriminated union (`TextEdit | ImageEdit | MarkupEdit | CommentEdit | InkEdit | ...`), per-page ops (rotate/crop/reorder/delete), OCR state, and snapshot-based undo/redo (100 steps, burst-coalesced). The original PDF is never mutated in place — edits are overlays until export.

**Adding a new edit type** touches four places: extend the `PdfEdit` union + add a factory in `useEditorStore.ts`, render it in `EditableLayer.tsx`, and bake it in `lib/exportPdf.ts`.

**Comments are edits too.** Highlight/underline/strikeout, sticky notes, ink, rectangle, line/arrow/oval/polygon/cloud and stamps are the "annotation family" (`isAnnotation` in `lib/annotations.ts`); each can carry `CommentFields` (note, author, review status, replies). `lib/annotationExport.ts` writes them either flattened or as native PDF annotations from one appearance-stream builder (chosen by `ExportOptions.annotations`, preference in `useCommentsUiStore`); `lib/xfdf.ts` converts them to/from XFDF; the sidebar's Comments tab is `CommentsPanel.tsx`. A new annotation type also needs a case in `annotationExport.ts` `build()` and `xfdf.ts`.

`src/hooks/useEditorActions.ts` is the unified action layer — TopBar, ToolRow, CommandPalette, and keyboard shortcuts all dispatch through it rather than calling the store directly.

### The frame around the page

- **Top row** (`TopBar.tsx`): tabs (always shown with a document), `NewMenu`, undo/redo, search, settings, and one `DownloadButton` whose arrow holds every other format. **Rail** (`ToolRail.tsx`): six groups. **Tool row** (`ToolRow.tsx`): the open group's labelled tools, and at its end what the tool in hand does and how to leave it. **Bottom pill** (`BottomBar.tsx`): page and zoom only; two-page view and full screen are in its zoom menu. Nothing but the pill floats over the page.
- Which group is open lives in `store/useToolGroupStore.ts`. A tool picked by key or palette brings its group along (`groupOfMode`), so a new `EditorMode` needs a group there, an entry in `components/toolCatalog.tsx` (name, hint, icon, shortcut id), and a button in `ToolRow.tsx`.
- Give a new control a visible label and put it in a group or a menu, not in a new bar. Menus use `MenuButton`/`MenuItem` (portal, focus, arrow keys). Row heights are `--rail-w` and `--tools-h`.
- Icons take their line thickness from `IconTheme` (`components/icons.tsx`): never pass `strokeWidth`, and use the sizes listed there.
- The palette ranks through `lib/paletteSearch.ts`; add the words people would type for a command to its `KEYWORDS`.
- Highlight, underline, strikeout, draw and redact stay on until Esc. Notes, stamps, shapes and added text put the tool down after one.
- Existing text that was opened but not changed is only _lifted_ (`liftEdit` in the store): no undo step, not dirty, and gone on deselect. Anything that reads `edits` for an export must run after `dropLift()`; the `exporting()` wrapper in `useEditorActions.ts` does this.

### One coordinate system: 800px screen space

All coordinates (edits, OCR boxes, text extraction, export) live in `VIEWER_WIDTH = 800` screen space, defined in `src/lib/pdfGeometry.ts`. Zoom is CSS-transform only. OCR recognition, the editor overlays, and the pdf-lib bake all share this space — never introduce a second coordinate system; convert at the boundary via `pdfGeometry.ts`.

### Two PDF libraries with distinct roles

- `pdfjs-dist` (+ `react-pdf`): rendering, text/image extraction. **Version is pinned to 5.4.296** — it must exactly match the version react-pdf bundles or rendering fails with an API/Worker mismatch.
- `pdf-lib` (+ fontkit): all mutation — baking edits, rotation, crop, merge/split, compress, Google Font subsetting — in `lib/exportPdf.ts`, `mergeSplitPdf.ts`, `pageInsert.ts`.

### OCR: three engines behind one dispatch

`src/lib/vlmOcr/dispatch.ts` routes to:

- **Tesseract.js** (WASM, `lib/ocr.ts`) — always available, singleton worker, Sauvola binarization preprocessing. Note: `word.is_bold` is always false under LSTM; bold is inferred from canvas ink density instead (`vlmOcr/fontSize.ts`).
- **Florence-2** (WebGPU, `vlmOcr/florence2.worker.ts`) — in-browser VLM via `@huggingface/transformers`, ~275MB model cached by the browser.
- **PaddleOCR.js** (beta, `vlmOcr/paddleOcr.ts`) — single-threaded only; models load from Baidu CDN.

All engines emit bounding boxes in the 800px space; `fontSize.ts` estimates font size/bold from box heights, and results become ordinary editable `TextEdit` overlays with background-sampled cover rectangles.

### Vite config is load-bearing — read the comments before touching it

`vite.config.ts` encodes several hard-won constraints: COOP/COEP headers for `SharedArrayBuffer` (multithreaded OCR; GitHub Pages can't set them, so production falls back to single-threaded), `process.env.DRAGGABLE_DEBUG` shim (react-rnd crashes without it), `optimizeDeps` include/exclude lists required by transformers.js and paddleocr's CJS imports, and ESM worker format for the VLM worker. Breaking any of these fails only at runtime, not build time.

### Print layouts, accessibility check, PDF/A

All three are command-palette tools (Export group) that bake the edits first, then post-process the bytes: `lib/printLayout.ts` (N-up + saddle-stitch booklet via `embedPages`; pure `plan*` functions are unit-tested), `lib/accessibility.ts` (structure-tree checks + title/language fixes), `lib/pdfa.ts` (best-effort PDF/A-2b: XMP, generated sRGB intent in `iccSrgb.ts`, file ID; it _reports_ unembedded fonts rather than fixing them and is not validator-certified). Dialogs live in `ComplianceDialogs.tsx`, sharing `ToolDialogShell.tsx` with `ExportToolsDialogs.tsx`.

### Getting files in

`lib/openFiles.ts` decides what happens to every dropped or picked file; components only call it. `openFiles` opens each file in a new tab (several non-image files: asks tabs or combine, see `usePreferencesStore`; all images: combines them), `dropFiles` handles window drops, `insertFiles` adds pages, and `combineAround` / `combineAsNew` serve `CombineDialog.tsx`. Questions go through `askChoice` (`useChoiceStore.ts`). A drop zone inside the window (Pages panel, Combine dialog) calls `preventDefault()` to claim a drop; `App.tsx` skips drops that are already claimed, so never use `stopPropagation` there (it leaves the drop overlay stuck). Images always go through `lib/imageFile.ts`, because pdf-lib takes only PNG/JPEG and ignores EXIF rotation. The store's `insertPages`/`surroundPages` toast their own errors and resolve to null on failure.

### Tabs: one document in the store, the rest parked

- `lib/tabs.ts` keeps every other open document whole in memory (`captureDocument`/`showDocument` in `useEditorStore.ts`) and swaps it in with one `setState`. The rest of the app only ever sees "the document". **New editor-store state counts as part of the document** and is swapped, unless its key is listed in `NOT_DOCUMENT`.
- Async work that writes to the document after an `await` (exports, page rewrites, imports) must run inside `holding(...)` (`lib/documentHold.ts`), or the user can switch tabs and it lands in the wrong file.
- The same `File` comes back when its tab does, so a cache keyed by `File` can hold pdf.js objects that are already destroyed. Clear it when the document leaves the screen, as `PdfViewer.tsx` does.
- Autosave (`lib/autosave.ts`) has one slot per tab; recovery reopens them all.

### Keyboard shortcuts and settings

- `lib/shortcuts.ts` is the only list of keys: `App.tsx` handles them from it, and tooltips and the Settings list are generated from it. Never hardcode a key elsewhere.
- `SettingsDialog.tsx` (General, Appearance, Keyboard shortcuts, Troubleshooting) edits the existing preference stores; it owns no state of its own. Diagnostics and resets are in `lib/troubleshooting.ts`.

### Viewer state and layout

- View-only state (theme, single/two-page layout, full screen, the open PDF's attachments and layers) lives in `src/store/useViewerStore.ts`, not the editor store — it isn't undoable, autosaved or exported. Theme and layout persist in `localStorage`.
- The page stage scrolls in **rows** (`lib/pageLayout.ts`): one page, or two side by side. Pages deleted in the organizer are in no row. Use `buildPageRows`/`stepPage`/`rowIndexOfPage` rather than assuming page index == virtual item index.
- Layer visibility works by wrapping `PDFPageProxy.prototype.render` (`lib/layers.ts`), because react-pdf can't pass `optionalContentConfigPromise`; `layerVersion` re-keys `<Page>`/`<Thumbnail>` to repaint.

### Word (.docx) import

`lib/docxToPdf.ts` lays a .docx out with `docx-preview` in a hidden sandboxed iframe, then rasterizes each page (html2canvas-pro) and overlays an invisible, extractable text layer (`docxLayout.ts`). Fidelity hinges on two things: Office fonts are aliased to metric-compatible clones (Calibri→Carlito, Cambria→Caladea, Arial→Arimo, Times New Roman→Tinos…) so lines wrap where Word wraps them, and Word's saved page breaks (`ignoreLastRenderedPageBreak: false`) are reused. `docxModel.ts` patches docx-preview's parsed model before rendering (section page breaks, header-row repeat, keep-with-next, per-page PAGE/NUMPAGES fields, Symbol/Wingdings bullets) — each works around a specific docx-preview gap documented there, along with dropping saved breaks that would duplicate a hard break, and rewriting "at least" line spacing (docx-preview's `calc(100% + Npt)` roughly doubles those lines). Capture onto a canvas created _inside_ the iframe: canvas text resolves font names in its own document.

- **Before parsing:** if docx-preview can't parse the file, `docxRepair.ts` rewrites the XML (Mac Word `mc:AlternateContent` pictures) and parsing is retried.
- **During layout:** VML shapes are rebuilt as HTML boxes (`htmlizeVmlShapes`). Hyphenation is off unless the document's settings turn it on. Rows taller than the space left on a page are split across pages (`splitRow`).
- **Capture:** pages are encoded as JPEG at 2× scale, or 1.5× for documents of more than 40 pages, to keep the PDF small.
- **Text layer:** characters outside WinAnsi go through glyphless Type3 fonts that have a ToUnicode map (`GlyphlessFonts`), so CJK and Cyrillic text stays extractable. Right-to-left lines are written in visual order, because that is what pdf.js expects.
- **Diagnostics:** a `console.warn` reports whether body text was lost or clipped.
- **Failures:** password-protected and old `.doc` files (OLE header) fail with a specific `ConversionError` message. Any other failure falls back to the plain-text path in `convertToPdf.ts`.

### Page size, crop and rotation

- `lib/pageBox.ts` maps between a page as the viewer shows it (after its own `/Rotate`, crop box, 800px wide) and PDF user space. Use it for anything that changes a page's box; a `PageOp` rotation is added to the page's own `/Rotate`, never put in its place.
- An edit's position is on the page as seen, before any `PageOp`. Anything that writes one into a file goes through `viewFrame`/`toUserSpace` in `pageBox.ts` (the bake, native annotations and XFDF all do); pdf-lib's `getWidth()`/`getHeight()` ignore `/Rotate` and the crop box. `turnedPageExport.test.ts` compares every edit type on turned and cropped pages with a plain page: add new types there.
- Page sizes are real rewrites of the file, one undo step (`changePageSizes` in the store). `lib/pageResize.ts` moves contents and annotations, and returns the shift for the overlay edits: `shiftEdit` needs to know every positional field of a new edit type.
- `ArtboardTool.tsx` (drag the edges; geometry in `lib/artboard.ts`) and the crop tool take over one page (`useViewerStore.pageTool`) and share `PageToolBar.tsx`. `PageSizeDialog.tsx` scales contents and handles several pages.
- Never use `window.confirm`: embedded browsers answer "no" without showing it. Do it and offer Undo in the toast (`toastWithUndo`), or use `askChoice`.

### Gotchas

- The page virtualizer works in **on-screen pixels**: row sizes are multiplied by `zoom`, and page shells sit at `item.start / zoom` inside the zoom-scaled spacer. Mixing unscaled offsets with the scroll container's `scrollTop` makes the page readout and jump-to-page wrong at any zoom other than 100%.

- Pages can be rotated by CSS. An overlay that turns a pointer position into page coordinates must use `pointerOnPage` (`lib/layerPointer.ts`); subtracting `getBoundingClientRect()` and dividing by zoom is wrong on a rotated page.

- A `useEffect` that resets its own trigger flag at the top cancels its own in-flight async work — reset in `finally` instead (this bit the OCR flows).
- When verifying in a real browser: pdf.js keeps the page busy so screenshot/read_page tools time out on this app — drive and assert with injected JavaScript instead.

## Picking the right models for workflows and subagents

Rankings, higher = better. Cost reflects what I actually pay, not list price. Intelligence is how hard a problem you can hand the model unsupervised. Taste covers UI/UX, code quality, API design, and copy.

| model    | cost | intelligence | taste |
| -------- | ---- | ------------ | ----- |
| sonnet-5 | 5    | 5            | 7     |
| opus-4.8 | 4    | 7            | 8     |
| fable-5  | 2    | 9            | 9     |

How to apply:

- These are defaults, not limits. You have standing permission to override them: if a cheaper model's output doesn't meet the bar, rerun or redo the work with a smarter model without asking. Judge the output, not the price tag. Escalating costs less than shipping mediocre work.
- Cost is a tie-breaker only; when axes conflict for anything that ships, intelligence > taste > cost.
- **Small / clear-spec tasks (mechanical edits, data entry, straightforward implementation): use sonnet-5.** It's the cheap default for well-scoped work.
- Anything user-facing (UI, copy, API design) needs taste ≥ 7.
- Reviews of plans/implementations: fable-5 or opus-4.8.
- Never use Haiku.
- Claude models (sonnet-5, opus-4.8, fable-5) run via the Agent/Workflow `model` parameter.

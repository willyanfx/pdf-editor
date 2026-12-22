import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { PDFDocument } from "pdf-lib";

// Decoding needs a browser; what a drop does with the images is under test.
vi.mock("./imageFile", async (original) => ({
  ...(await original<typeof import("./imageFile")>()),
  imageFileToDataUrl: async (f: File) => `data:image/png;base64,${f.name}`,
  imageSize: async () => ({ width: 800, height: 400 }),
}));

import { useChoiceStore } from "../store/useChoiceStore";
import { isDocumentDirty, useEditorStore } from "../store/useEditorStore";
import { usePreferencesStore } from "../store/usePreferencesStore";
import { useTabsStore } from "../store/useTabsStore";
import { useToastStore } from "../store/useToastStore";
import { __resetTabs, switchTab } from "./tabs";
import {
  addImageDataUrl,
  addImages,
  combineAround,
  combineAsNew,
  dropFiles,
  openFiles,
  usableFiles,
} from "./openFiles";

const store = () => useEditorStore.getState();
const messages = () => useToastStore.getState().toasts.map((t) => t.message);
const image = (name: string) => new File([new Uint8Array([1])], name, { type: "image/png" });

/** A PDF whose page widths identify its pages. */
async function pdf(name: string, widths: number[]): Promise<File> {
  const doc = await PDFDocument.create();
  for (const w of widths) doc.addPage([w, 700]);
  return new File([(await doc.save()).slice()], name, { type: "application/pdf" });
}

async function shownWidths(): Promise<number[]> {
  const doc = await PDFDocument.load(await store().file!.arrayBuffer());
  const order = store().pageOrder.length ? store().pageOrder : doc.getPageIndices();
  return order.map((i) => doc.getPage(i).getWidth());
}

function open(file: File, pages: number) {
  store().setFile(file);
  store().setNumPages(pages);
}

/** Answer the next question; resolves to its option ids. */
async function answer(id: string | null): Promise<string[]> {
  await vi.waitFor(() => expect(useChoiceStore.getState().pending).not.toBeNull());
  const { options, resolve } = useChoiceStore.getState().pending!;
  resolve(id);
  return options.map((o) => o.id);
}

const tabNames = () => useTabsStore.getState().tabs.map((t) => t.name);

beforeEach(() => {
  __resetTabs();
  usePreferencesStore.setState({ openSeveral: "ask" });
  useEditorStore.setState({ file: null, edits: [], _past: [], _future: [], numPages: 0 });
  useToastStore.setState({ toasts: [] });
});
afterEach(() => useChoiceStore.setState({ pending: null }));

test("several files can become one document, in order", async () => {
  const dropped = dropFiles([await pdf("a.pdf", [101, 102]), await pdf("b.pdf", [201])], null);
  expect(await answer("combine")).toEqual(["tabs", "combine"]);
  await dropped;
  expect(tabNames()).toEqual(["Combined.pdf"]);
  expect(await shownWidths()).toEqual([101, 102, 201]);
  expect(isDocumentDirty()).toBe(true);
});

test("several files can open in a tab each, and Settings can skip the question", async () => {
  usePreferencesStore.setState({ openSeveral: "tabs" });
  await openFiles([await pdf("a.pdf", [101]), await pdf("b.pdf", [201])]);
  expect(tabNames()).toEqual(["a.pdf", "b.pdf"]);
  expect(await shownWidths()).toEqual([201]);
});

test("backing out of the question opens nothing", async () => {
  const opening = openFiles([await pdf("a.pdf", [101]), await pdf("b.pdf", [201])]);
  await answer(null);
  await opening;
  expect(tabNames()).toEqual([]);
  expect(store().file).toBeNull();
});

test("a PDF dropped on an open document opens beside it or adds its pages", async () => {
  await openFiles([await pdf("mine.pdf", [100])]);
  store().setNumPages(1);
  const mine = store().file;
  const dropped = dropFiles([await pdf("other.pdf", [200])], null);
  expect(await answer(null)).toEqual(["open", "add"]);
  await dropped;
  expect(store().file).toBe(mine);

  const again = dropFiles([await pdf("other.pdf", [200])], null);
  await answer("add");
  await again;
  expect(await shownWidths()).toEqual([100, 200]);
  expect(tabNames()).toEqual(["mine.pdf"]);

  const third = dropFiles([await pdf("third.pdf", [300])], null);
  await answer("open");
  await third;
  expect(tabNames()).toEqual(["mine.pdf", "third.pdf"]);
  expect(await shownWidths()).toEqual([300]);
});

test("opening a file leaves undownloaded changes safe in their own tab", async () => {
  await openFiles([await pdf("mine.pdf", [100])]);
  store().setNumPages(1);
  store().rotatePages([0], 90);
  await openFiles([await pdf("clean.pdf", [200])]);
  expect(store().file?.name).toBe("clean.pdf");
  expect(store().pageOps).toEqual([]);

  switchTab(useTabsStore.getState().tabs[0].id);
  expect(store().pageOps).toEqual([{ pageIndex: 0, rotation: 90 }]);
  expect(isDocumentDirty()).toBe(true);
});

test("one dropped image lands where it was dropped, in proportion", async () => {
  open(await pdf("mine.pdf", [100]), 1);
  const dropped = dropFiles([image("one.png")], {
    pageIndex: 0,
    x: 400,
    y: 500,
    pageHeight: 1000,
  });
  expect(await answer("place")).toEqual(["place", "pages"]);
  await dropped;
  expect(store().edits).toMatchObject([{ type: "image", x: 200, y: 400, width: 400, height: 200 }]);
});

test("dropped images can become pages after the page they were dropped on", async () => {
  open(await pdf("mine.pdf", [100, 200]), 2);
  store().setPageOrder([1, 0]);
  const { insertPages } = store();
  const insert = vi.fn(async () => null);
  useEditorStore.setState({ insertPages: insert });
  try {
    const onPage = { pageIndex: 1, x: 400, y: 500, pageHeight: 1000 };
    for (const [point, position] of [
      [onPage, 1],
      [null, 2],
    ] as const) {
      const dropped = dropFiles([image("one.png")], point);
      await answer("pages");
      await dropped;
      expect(insert).toHaveBeenLastCalledWith(expect.anything(), position, undefined);
    }
  } finally {
    useEditorStore.setState({ insertPages });
  }
  expect(store().edits).toEqual([]);
});

test("several images on an open document can all be placed, none hiding another", async () => {
  open(await pdf("mine.pdf", [100]), 1);
  const dropped = dropFiles([image("one.png"), image("two.png"), image("three.png")], null);
  expect(await answer("place")).toEqual(["place", "pages"]);
  await dropped;
  expect(new Set(store().edits.map((e) => `${e.x},${e.y}`)).size).toBe(3);
  store().undo();
  expect(store().edits).toEqual([]);
});

test("files the app can't use are named, and the rest still open", async () => {
  await dropFiles([new File(["x"], "clip.mp4"), await pdf("a.pdf", [101])], null);
  expect(store().file?.name).toBe("a.pdf");
  expect(messages().join()).toContain("clip.mp4");
});

test("a damaged file in a batch is named and nothing is replaced", async () => {
  open(await pdf("mine.pdf", [100]), 1);
  const mine = store().file;
  expect(await combineAround([], [new File(["junk"], "bad.pdf")])).toBe(false);
  expect(store().file).toBe(mine);
  expect(messages().join()).toContain("bad.pdf");
});

test("combining around the open document keeps its edits and is one undo step", async () => {
  open(await pdf("mine.pdf", [100, 110]), 2);
  store().addEdit({
    id: "e",
    type: "rectangle",
    pageIndex: 1,
    x: 1,
    y: 2,
    width: 3,
    height: 4,
  } as Parameters<ReturnType<typeof store>["addEdit"]>[0]);
  const before = [await pdf("cover.pdf", [201, 202])];
  expect(await combineAround(before, [await pdf("end.pdf", [301])])).toBe(true);
  expect(await shownWidths()).toEqual([201, 202, 100, 110, 301]);
  expect(store().edits[0].pageIndex).toBe(3);

  store().undo();
  expect(await shownWidths()).toEqual([100, 110]);
  expect(store().edits[0].pageIndex).toBe(1);
});

test("a signature goes into the targeted zone, scaled to fit, and the target clears", async () => {
  open(await pdf("mine.pdf", [100, 110]), 2);
  store().setSignaturePlacement({ pageIndex: 1, x: 300, y: 400, width: 110, height: 48 });
  addImageDataUrl("data:image/png;base64,sig", { width: 220, height: 80 });
  expect(store().edits).toMatchObject([
    { type: "image", pageIndex: 1, x: 300, y: 400, width: 110, height: 40 },
  ]);
  expect(store().signaturePlacement).toBeNull();
});

test("a new combination that fails says so, and one that works counts as unsaved", async () => {
  const good = await pdf("a.pdf", [101]);
  expect(await combineAsNew([good, new File(["junk"], "bad.pdf")])).toBe(false);
  expect(store().file).toBeNull();
  expect(messages().join()).toContain("bad.pdf");

  expect(await combineAsNew([good, await pdf("b.pdf", [201])])).toBe(true);
  expect(isDocumentDirty()).toBe(true);
});

test("images and pages are recognized by type when the name doesn't say", () => {
  const files = [
    new File([], "photo.jfif", { type: "image/jpeg" }),
    new File([], "download", { type: "image/png" }),
    new File([], "page", { type: "text/html" }),
  ];
  expect(usableFiles(files)).toEqual(files);
  expect(messages()).toEqual([]);
});

test("many picked images all stay on the page", async () => {
  open(await pdf("mine.pdf", [100]), 1);
  await addImages(Array.from({ length: 30 }, (_, i) => image(`${i}.png`)));
  const { edits } = store();
  expect(new Set(edits.map((e) => `${e.x},${e.y}`)).size).toBe(30);
  expect(Math.max(...edits.map((e) => e.x + e.width))).toBeLessThanOrEqual(800);
  expect(Math.max(...edits.map((e) => e.y + e.height))).toBeLessThanOrEqual(1036);
});

test("images are not dropped silently when the document changes under them", async () => {
  open(await pdf("mine.pdf", [100]), 1);
  const other = await pdf("other.pdf", [100]);
  const adding = addImages([image("one.png")]);
  open(other, 1);
  await adding;
  expect(store().edits).toEqual([]);
  expect(messages().join()).toContain("weren’t added");
});

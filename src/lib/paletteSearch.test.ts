import { describe, expect, it } from "vite-plus/test";
import { searchCommands } from "./paletteSearch";

const COMMANDS = [
  { id: "page-delete", group: "Pages", label: "Delete this page" },
  { id: "download-docx", group: "Export", label: "Download as a Word document" },
  { id: "protect", group: "Export", label: "Protect PDF (password & permissions)…" },
  { id: "export-csv", group: "Export", label: "Export text as CSV" },
  { id: "compress", group: "Export", label: "Compress PDF…" },
  { id: "add-image", group: "Add", label: "Add image" },
];
const found = (query: string) => searchCommands(COMMANDS, query).map((c) => c.id);

describe("searchCommands", () => {
  it("lists everything for an empty search", () => {
    expect(found("  ")).toHaveLength(COMMANDS.length);
  });

  it("finds words in any order, with others between them", () => {
    expect(found("delete page")).toEqual(["page-delete"]);
    expect(found("page delete")).toEqual(["page-delete"]);
  });

  it("knows the other names for things", () => {
    expect(found("excel")).toEqual(["export-csv"]);
    expect(found("smaller")).toEqual(["compress"]);
    expect(found("photo")).toEqual(["add-image"]);
  });

  it("matches from the start of a word, so 'word' is not 'password'", () => {
    expect(found("wor")[0]).toBe("download-docx");
    expect(found("export word")).toEqual(["download-docx"]);
  });

  it("puts matches in the name before matches in other words", () => {
    expect(found("export")[0]).toBe("export-csv");
  });

  it("finds nothing when a word fits nothing", () => {
    expect(found("delete banana")).toEqual([]);
  });
});

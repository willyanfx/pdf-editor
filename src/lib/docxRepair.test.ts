import { expect, test } from "vite-plus/test";
import { unwrapPictureFills } from "./docxRepair";

const fill = (id: string) => `<pic:blipFill><a:blip r:embed="${id}"/></pic:blipFill>`;

test("unwrapPictureFills keeps a picture's fallback fill", () => {
  const xml =
    `<pic:pic><pic:nvPicPr/><ve:AlternateContent><ve:Choice Requires="ma">${fill("rId1")}</ve:Choice>` +
    `<ve:Fallback>${fill("rId2")}</ve:Fallback></ve:AlternateContent><pic:spPr/></pic:pic>`;
  expect(unwrapPictureFills(xml)).toBe(
    `<pic:pic><pic:nvPicPr/>${fill("rId2")}<pic:spPr/></pic:pic>`,
  );
});

test("unwrapPictureFills uses the choice when there is no fallback", () => {
  const xml = `<mc:AlternateContent><mc:Choice Requires="ma">${fill("rId1")}</mc:Choice></mc:AlternateContent>`;
  expect(unwrapPictureFills(xml)).toBe(fill("rId1"));
});

test("unwrapPictureFills leaves other alternate content alone", () => {
  const shape =
    `<mc:AlternateContent><mc:Choice Requires="wps"><w:drawing/></mc:Choice>` +
    `<mc:Fallback><w:pict/></mc:Fallback></mc:AlternateContent>`;
  expect(unwrapPictureFills(shape)).toBe(shape);
  // Only the innermost block holding a picture fill is unwrapped.
  const nested =
    `<mc:AlternateContent><mc:Choice Requires="wps"><pic:pic><ve:AlternateContent>` +
    `<ve:Choice Requires="ma">${fill("rId1")}</ve:Choice><ve:Fallback>${fill("rId2")}</ve:Fallback>` +
    `</ve:AlternateContent></pic:pic></mc:Choice><mc:Fallback><w:pict/></mc:Fallback></mc:AlternateContent>`;
  expect(unwrapPictureFills(nested)).toBe(
    `<mc:AlternateContent><mc:Choice Requires="wps"><pic:pic>${fill("rId2")}</pic:pic></mc:Choice>` +
      `<mc:Fallback><w:pict/></mc:Fallback></mc:AlternateContent>`,
  );
});

// protects=the macOS menu-bar icon is a valid PNG of the size asked for, black with the shape only in the alpha (so macOS can paint it white or black), transparent at the corners and solid in the body of the briefcase, with the Retina file twice the size and both named as template images;
// fails_when=the committed icon files are not what the script draws, the file is not a PNG, a pixel has a colour (the system could not repaint it), the corners are drawn, the briefcase is empty, or the output names lose the "Template" ending macOS looks for;
// no_claim=how the icon looks in the menu bar, which only the app on macOS shows;
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { OUTPUTS, encodePng, renderGlyph } from "./tray-icon.mjs";

/** Reads an 8-bit RGBA PNG without filters: its size and its pixels. */
function decodePng(png: Buffer): { width: number; height: number; pixels: Buffer } {
  let at = 8;
  let width = 0;
  let height = 0;
  const data: Buffer[] = [];
  while (at < png.length) {
    const length = png.readUInt32BE(at);
    const type = png.subarray(at + 4, at + 8).toString("ascii");
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
    }
    if (type === "IDAT") data.push(body);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const pixels = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    raw.copy(pixels, y * width * 4, y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1));
  }
  return { width, height, pixels };
}

describe("menu-bar icon", () => {
  it("is black with the shape in the alpha, empty at the corners and solid in the middle of the briefcase", () => {
    for (const size of [18, 36]) {
      const pixels: Buffer = renderGlyph(size);
      expect(pixels.length).toBe(size * size * 4);
      for (let at = 0; at < pixels.length; at += 4) {
        // No colour at all: only the alpha says where the briefcase is.
        expect([pixels[at], pixels[at + 1], pixels[at + 2]]).toEqual([0, 0, 0]);
      }
      const alpha = (x: number, y: number) => pixels[(y * size + x) * 4 + 3];
      expect(alpha(0, 0)).toBe(0);
      expect(alpha(size - 1, size - 1)).toBe(0);
      // The lower half of the body is solid.
      expect(alpha(Math.floor(size / 2), Math.floor(size * 0.75))).toBe(255);
    }
  });

  it("encodes a PNG of the size asked for that reads back to the same pixels", () => {
    const pixels: Buffer = renderGlyph(18);
    const png: Buffer = encodePng(18, pixels);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.readUInt32BE(16)).toBe(18);
    expect(png.readUInt32BE(20)).toBe(18);
    // RGBA, 8 bits.
    expect([png[24], png[25]]).toEqual([8, 6]);
    // The data of the one IDAT chunk, without the filter byte of each row.
    const dataLength = png.readUInt32BE(33);
    const raw = inflateSync(png.subarray(41, 41 + dataLength));
    const rebuilt = Buffer.alloc(18 * 18 * 4);
    for (let y = 0; y < 18; y += 1)
      raw.copy(rebuilt, y * 18 * 4, y * (18 * 4 + 1) + 1, (y + 1) * (18 * 4 + 1));
    expect(rebuilt.equals(pixels)).toBe(true);
  });

  it("names its files as template images, the second one for Retina screens at twice the size", () => {
    expect(OUTPUTS).toEqual([
      { name: "trayTemplate.png", size: 18 },
      { name: "trayTemplate@2x.png", size: 36 },
    ]);
  });

  it("is the drawing the repository holds: the committed files decode to the pixels the script draws", () => {
    // The bytes of a PNG depend on the zlib that wrote it, so the pixels are compared, not the file.
    for (const { name, size } of OUTPUTS as Array<{ name: string; size: number }>) {
      const held = readFileSync(new URL(`../apps/desktop/build/${name}`, import.meta.url));
      const { width, height, pixels } = decodePng(held);
      expect([width, height]).toEqual([size, size]);
      expect(pixels.equals(renderGlyph(size))).toBe(true);
    }
  });
});

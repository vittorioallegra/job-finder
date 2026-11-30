// Makes the macOS menu-bar icon: the briefcase of the app icon in black on a transparent ground.
// macOS paints such a "template" image itself, white on a dark menu bar and black on a light one.
// Run `node scripts/tray-icon.mjs` to write apps/desktop/build/trayTemplate.png (18 px) and
// trayTemplate@2x.png (36 px). No dependencies: the PNG is written by hand.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The briefcase on the app icon's 1024-unit grid. */
const BODY = { x0: 232, x1: 792, y0: 330, y1: 740, r: 55 };
/** A line across the body, drawn thicker than on the app icon so it still shows at 18 px. */
const SEAM = { y0: 486, y1: 530 };
const HANDLE_OUTER = { x0: 392, x1: 632, y0: 218, y1: 336, r: 45 };
const HANDLE_INNER = { x0: 436, x1: 588, y0: 262, y1: 336, r: 18 };
/** The box of the whole glyph, centred in the icon with a margin. */
const GLYPH = { cx: 512, cy: 479, width: 560 };
/** Share of the icon's width the glyph takes. */
const FILL = 16 / 18;

function inRoundedRect(x, y, box) {
  if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) return false;
  const cx = x < box.x0 + box.r ? box.x0 + box.r : x > box.x1 - box.r ? box.x1 - box.r : x;
  const cy = y < box.y0 + box.r ? box.y0 + box.r : y > box.y1 - box.r ? box.y1 - box.r : y;
  return (x - cx) ** 2 + (y - cy) ** 2 <= box.r ** 2;
}

function inGlyph(x, y) {
  const body = inRoundedRect(x, y, BODY) && !(y > SEAM.y0 && y < SEAM.y1);
  const handle = inRoundedRect(x, y, HANDLE_OUTER) && !inRoundedRect(x, y, HANDLE_INNER);
  return body || handle;
}

/** The glyph as RGBA bytes for a square icon of `size` pixels: black, with the shape in the alpha. */
export function renderGlyph(size, samples = 8) {
  const pixels = Buffer.alloc(size * size * 4);
  const unitsPerPixel = GLYPH.width / (size * FILL);
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let covered = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const x = GLYPH.cx + (px + (sx + 0.5) / samples - size / 2) * unitsPerPixel;
          const y = GLYPH.cy + (py + (sy + 0.5) / samples - size / 2) * unitsPerPixel;
          if (inGlyph(x, y)) covered += 1;
        }
      }
      const at = (py * size + px) * 4;
      pixels[at + 3] = Math.round((covered / (samples * samples)) * 255);
    }
  }
  return pixels;
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), 8 + data.length);
  return out;
}

/** An RGBA image as PNG bytes. */
export function encodePng(size, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bits per channel
  header[9] = 6; // RGBA
  const rows = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    rgba.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** The files macOS reads: the "Template" name marks the image as one it paints itself. */
export const OUTPUTS = [
  { name: "trayTemplate.png", size: 18 },
  { name: "trayTemplate@2x.png", size: 36 },
];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = join(dirname(fileURLToPath(import.meta.url)), "..", "apps", "desktop", "build");
  mkdirSync(folder, { recursive: true });
  for (const { name, size } of OUTPUTS) {
    writeFileSync(join(folder, name), encodePng(size, renderGlyph(size)));
    console.log(`wrote ${join(folder, name)}`);
  }
}

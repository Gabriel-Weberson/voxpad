import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUILD_DIR = path.resolve(__dirname, '../build');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function drawVoxPadIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const cornerR = size * 0.22;
  const pad = size * 0.04;

  const roundedRectDist = (x, y) => {
    const hw = size / 2 - pad - cornerR;
    const hh = size / 2 - pad - cornerR;
    const dx = Math.max(Math.abs(x - cx) - hw, 0);
    const dy = Math.max(Math.abs(y - cy) - hh, 0);
    return Math.hypot(dx, dy) - cornerR;
  };

  // Three crisp audio equalizer bars inside rounded dark-violet badge
  const bars = [
    { x: size * 0.30, w: size * 0.10, h: size * 0.30 },
    { x: size * 0.50, w: size * 0.11, h: size * 0.54 },
    { x: size * 0.70, w: size * 0.10, h: size * 0.36 }
  ];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const dist = roundedRectDist(x + 0.5, y + 0.5);
      if (dist > 1) continue;

      const edgeAlpha = dist > 0 ? 1 - dist : 1;
      const t = (x + y) / (size * 2);

      // Vibrant electric violet -> cyan studio gradient
      let r = Math.round(118 * (1 - t) + 6 * t);
      let g = Math.round(58 * (1 - t) + 182 * t);
      let b = Math.round(238 * (1 - t) + 212 * t);

      // Subtle inner dark frame for depth
      const innerDist = roundedRectDist(x + 0.5, y + 0.5) + size * 0.055;
      if (innerDist < 0) {
        r = Math.round(r * 0.25 + 14);
        g = Math.round(g * 0.25 + 17);
        b = Math.round(b * 0.25 + 28);
      }

      // Orbit ring hint
      const ringDist = Math.abs(Math.hypot(x + 0.5 - cx, y + 0.5 - cy) - size * 0.36);
      if (ringDist < size * 0.014) {
        const k = 1 - ringDist / (size * 0.014);
        r = Math.round(r * (1 - k * 0.45) + 34 * k * 0.45);
        g = Math.round(g * (1 - k * 0.45) + 211 * k * 0.45);
        b = Math.round(b * (1 - k * 0.45) + 238 * k * 0.45);
      }

      // Draw crisp white pill bars
      for (const bar of bars) {
        const bx = Math.abs(x + 0.5 - bar.x);
        const by = Math.abs(y + 0.5 - cy);
        const rx = bar.w / 2;
        const ry = bar.h / 2 - rx;
        const d = Math.hypot(Math.max(bx - 0, 0), Math.max(by - ry, 0)) - rx;
        if (d <= 0.8) {
          const ba = d > 0 ? 1 - d / 0.8 : 1;
          r = Math.round(r * (1 - ba) + 255 * ba);
          g = Math.round(g * (1 - ba) + 255 * ba);
          b = Math.round(b * (1 - ba) + 255 * ba);
        }
      }

      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = Math.round(edgeAlpha * 255);
    }
  }

  return encodePng(size, size, rgba);
}

/**
 * Packs multiple PNG frames into a standard multi-resolution Windows .ICO file.
 */
function buildIcoFromPngs(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // Icon type
  header.writeUInt16LE(entries.length, 4);

  let offset = 6 + entries.length * 16;
  const dirEntries = [];
  const bodies = [];

  for (const { size, png } of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = size >= 256 ? 0 : size;
    dir[1] = size >= 256 ? 0 : size;
    dir[2] = 0;
    dir[3] = 0;
    dir.writeUInt16LE(1, 4);
    dir.writeUInt16LE(32, 6);
    dir.writeUInt32LE(png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    bodies.push(png);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...bodies]);
}

fs.mkdirSync(BUILD_DIR, { recursive: true });
const png256 = drawVoxPadIcon(256);
const png64 = drawVoxPadIcon(64);
const png32 = drawVoxPadIcon(32);
const png16 = drawVoxPadIcon(16);

fs.writeFileSync(path.join(BUILD_DIR, 'icon.png'), png256);
fs.writeFileSync(
  path.join(BUILD_DIR, 'icon.ico'),
  buildIcoFromPngs([
    { size: 256, png: png256 },
    { size: 64, png: png64 },
    { size: 32, png: png32 },
    { size: 16, png: png16 }
  ])
);
console.log('Icons generated in build/icon.png and build/icon.ico');

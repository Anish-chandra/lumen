import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Generates the app icons without any image dependency.
 *
 * The mark is a rounded indigo tile with a white "light ring" and core dot.
 * PNGs are written by hand (RGBA, filter 0) and the .ico wraps PNG frames,
 * which Windows Vista and later support natively.
 */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let crc = -1;
  for (let i = 0; i < buffer.length; i += 1) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

function roundedRectCoverage(x, y, size) {
  const margin = size * 0.055;
  const radius = size * 0.225;
  const left = margin;
  const top = margin;
  const right = size - margin;
  const bottom = size - margin;
  const cx = Math.min(Math.max(x, left + radius), right - radius);
  const cy = Math.min(Math.max(y, top + radius), bottom - radius);
  const distance = Math.hypot(x - cx, y - cy);
  return clamp01(radius + 0.5 - distance);
}

function render(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const ringRadius = size * 0.235;
  const ringWidth = size * 0.052;
  const coreRadius = size * 0.072;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = (y * size + x) * 4;
      const tile = roundedRectCoverage(x + 0.5, y + 0.5, size);
      if (tile <= 0) continue;

      // Diagonal indigo → violet gradient with a soft top-left highlight.
      const t = clamp01((x / size) * 0.55 + (y / size) * 0.45);
      let r = Math.round(79 + (139 - 79) * t);
      let g = Math.round(70 + (92 - 70) * t);
      let b = Math.round(229 + (246 - 229) * t);
      const glow = Math.max(0, 1 - Math.hypot(x - size * 0.32, y - size * 0.26) / (size * 0.55));
      r = Math.round(r + (255 - r) * glow * 0.16);
      g = Math.round(g + (255 - g) * glow * 0.16);
      b = Math.round(b + (255 - b) * glow * 0.16);

      const distance = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const ring = clamp01(ringWidth / 2 + 0.5 - Math.abs(distance - ringRadius));
      const core = clamp01(coreRadius + 0.5 - distance);
      const white = Math.max(ring, core);
      if (white > 0) {
        r = Math.round(r + (255 - r) * white);
        g = Math.round(g + (255 - g) * white);
        b = Math.round(b + (255 - b) * white);
      }

      rgba[index] = r;
      rgba[index + 1] = g;
      rgba[index + 2] = b;
      rgba[index + 3] = Math.round(tile * 255);
    }
  }
  return encodePng(size, size, rgba);
}

function encodeIco(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  const entries = [];
  let offset = 6 + frames.length * 16;
  for (const { size, data } of frames) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += data.length;
    entries.push(entry);
  }
  return Buffer.concat([header, ...entries, ...frames.map((frame) => frame.data)]);
}

const outDir = path.join(process.cwd(), 'resources');
fs.mkdirSync(outDir, { recursive: true });

const sizes = [16, 24, 32, 48, 64, 128, 256, 512];
const frames = sizes.map((size) => ({ size, data: render(size) }));

fs.writeFileSync(path.join(outDir, 'icon.png'), render(512));
fs.writeFileSync(path.join(outDir, 'icon.ico'), encodeIco(frames.filter((frame) => frame.size <= 256)));
fs.writeFileSync(path.join(outDir, 'icon-256.png'), render(256));

console.log(`[icons] wrote ${path.join(outDir, 'icon.png')}, icon.ico and icon-256.png`);

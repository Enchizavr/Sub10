import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const iconsDir = path.resolve("src-tauri/icons");
fs.mkdirSync(iconsDir, { recursive: true });

// CRC32 table for valid PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function renderBadgeRgba(size) {
  const buf = Buffer.alloc(size * size * 4);
  const half = size / 2;
  const cornerRadius = size * 0.22;

  const insideRoundedRect = (x, y, margin) => {
    const min = margin;
    const max = size - margin;
    if (x < min || x > max || y < min || y > max) return false;
    const innerMin = min + cornerRadius;
    const innerMax = max - cornerRadius;
    let dx = 0;
    let dy = 0;
    if (x < innerMin) dx = innerMin - x;
    else if (x > innerMax) dx = x - innerMax;
    if (y < innerMin) dy = innerMin - y;
    else if (y > innerMax) dy = y - innerMax;
    return dx * dx + dy * dy <= cornerRadius * cornerRadius;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const cx = x + 0.5;
      const cy = y + 0.5;

      if (!insideRoundedRect(cx, cy, size * 0.04)) {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 0;
        continue;
      }

      // Base indigo -> deep slate gradient
      const t = (cx + cy) / (2 * size);
      let r = Math.round(24 + (79 - 24) * t);
      let g = Math.round(28 + (70 - 28) * t);
      let b = Math.round(48 + (229 - 48) * t);
      let a = 255;

      // Subtle inner border highlight
      if (!insideRoundedRect(cx, cy, size * 0.085)) {
        r = Math.min(255, r + 35);
        g = Math.min(255, g + 38);
        b = Math.min(255, b + 55);
      }

      // Draw crisp play/cut chevron in center + emerald sub-10 dot
      const nx = (cx - half) / size;
      const ny = (cy - half) / size;

      // Play triangle slightly shifted left
      const triLeft = -0.16;
      const triRight = 0.20;
      const inTri =
        nx >= triLeft &&
        nx <= triRight &&
        Math.abs(ny) <= (triRight - nx) * 0.68;

      if (inTri) {
        r = 248;
        g = 250;
        b = 252;
      }

      // Emerald speed/check accent dot at bottom-right
      const dx = nx - 0.21;
      const dy = ny - 0.21;
      if (dx * dx + dy * dy <= 0.095 * 0.095) {
        r = 16;
        g = 185;
        b = 129;
      }

      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = a;
    }
  }
  return buf;
}

function encodePng(size, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0; // filter type None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function buildIco(pngEntries) {
  // Multi-size ICO embedding PNG payloads (supported on Windows Vista+)
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = 1 (icon)
  header.writeUInt16LE(pngEntries.length, 4);

  const dirEntries = [];
  let offset = 6 + pngEntries.length * 16;
  for (const { size, png } of pngEntries) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0; // color palette
    entry[3] = 0; // reserved
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...pngEntries.map((e) => e.png)]);
}

const p32 = encodePng(32, renderBadgeRgba(32));
const p128 = encodePng(128, renderBadgeRgba(128));
const p256 = encodePng(256, renderBadgeRgba(256));
const p16 = encodePng(16, renderBadgeRgba(16));
const p48 = encodePng(48, renderBadgeRgba(48));

fs.writeFileSync(path.join(iconsDir, "32x32.png"), p32);
fs.writeFileSync(path.join(iconsDir, "128x128.png"), p128);
fs.writeFileSync(path.join(iconsDir, "128x128@2x.png"), p256);
fs.writeFileSync(path.join(iconsDir, "icon.png"), p256);
fs.writeFileSync(
  path.join(iconsDir, "icon.ico"),
  buildIco([
    { size: 16, png: p16 },
    { size: 32, png: p32 },
    { size: 48, png: p48 },
    { size: 256, png: p256 },
  ])
);

console.log("Generated Tauri icons in", iconsDir);

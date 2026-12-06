import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const extSrcDir = path.join(root, 'chrome-extension');
const outDir = path.join(root, 'dist-extension');

if (!fs.existsSync(distDir)) {
  console.error('Error: dist/ not found. Run `npm run build` first.');
  process.exit(1);
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.cpSync(distDir, outDir, { recursive: true });
fs.cpSync(extSrcDir, outDir, { recursive: true });

// Generate clean PNG icons (16, 48, 128) for Chrome Extension manifest
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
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

function makeIconPng(size) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      const nx = x / size;
      const ny = y / size;
      // Rounded square mask
      const r = 0.24;
      const dx = Math.max(0, Math.abs(nx - 0.5) - (0.5 - r));
      const dy = Math.max(0, Math.abs(ny - 0.5) - (0.5 - r));
      const inside = dx * dx + dy * dy <= r * r;
      if (!inside) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
      } else {
        // M3 Expressive blue-to-amber gradient
        const t = (nx + ny) * 0.5;
        raw[idx] = Math.round(59 + t * 187);
        raw[idx + 1] = Math.round(130 + t * 71);
        raw[idx + 2] = Math.round(246 - t * 177);
        raw[idx + 3] = 255;
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const iconsDir = path.join(outDir, 'icons');
fs.mkdirSync(iconsDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  fs.writeFileSync(path.join(iconsDir, `icon-${size}.png`), makeIconPng(size));
}

console.log(`Chrome Extension packaged cleanly at: ${outDir}`);

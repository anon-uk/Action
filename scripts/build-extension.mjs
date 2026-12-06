import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const extSrcDir = path.join(root, 'chrome-extension');
const outDir = path.join(root, 'dist-extension');
const releaseDir = path.join(root, 'release');
const storeAssetsDir = path.join(root, 'store-assets');

if (!fs.existsSync(distDir)) {
  console.error('Error: dist/ not found. Run `npm run build` first.');
  process.exit(1);
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.cpSync(distDir, outDir, { recursive: true });
fs.cpSync(extSrcDir, outDir, { recursive: true });

// Remove any unused Vite starter files from the extension package
for (const unused of ['favicon.svg', 'icons.svg']) {
  const p = path.join(outDir, unused);
  if (fs.existsSync(p)) fs.rmSync(p, { force: true });
}

// Generate crisp PNG icons (16, 32, 48, 128) — M3 Expressive rounded squircle + white Play glyph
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

function pointInTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const v0x = cx - ax;
  const v0y = cy - ay;
  const v1x = bx - ax;
  const v1y = by - ay;
  const v2x = px - ax;
  const v2y = py - ay;
  const dot00 = v0x * v0x + v0y * v0y;
  const dot01 = v0x * v1x + v0y * v1y;
  const dot02 = v0x * v2x + v0y * v2y;
  const dot11 = v1x * v1x + v1y * v1y;
  const dot12 = v1x * v2x + v1y * v2y;
  const invDenom = 1 / (dot00 * dot11 - dot01 * dot01);
  const u = (dot11 * dot02 - dot01 * dot12) * invDenom;
  const v = (dot00 * dot12 - dot01 * dot02) * invDenom;
  return u >= 0 && v >= 0 && u + v <= 1;
}

function makeIconPng(size) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;

      // M3 Expressive squircle mask with subtle outer padding
      const pad = 0.04;
      const r = 0.24;
      const dx = Math.max(0, Math.abs(nx - 0.5) - (0.5 - pad - r));
      const dy = Math.max(0, Math.abs(ny - 0.5) - (0.5 - pad - r));
      const inside = dx * dx + dy * dy <= r * r;

      if (!inside) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      // Crisp centered Play glyph
      const inPlay = pointInTriangle(nx, ny, 0.37, 0.28, 0.37, 0.72, 0.72, 0.5);
      // Small magnetic timeline bar accent along bottom
      const inBar = ny >= 0.79 && ny <= 0.85 && nx >= 0.24 && nx <= 0.76;

      if (inPlay) {
        raw[idx] = 255;
        raw[idx + 1] = 255;
        raw[idx + 2] = 255;
        raw[idx + 3] = 255;
      } else if (inBar) {
        // Iconic FCP amber-gold magnetic storyline accent
        raw[idx] = 247;
        raw[idx + 1] = 201;
        raw[idx + 2] = 72;
        raw[idx + 3] = 255;
      } else {
        // Expressive Google Indigo -> Cobalt gradient
        const t = (nx * 0.65 + ny * 0.35);
        raw[idx] = Math.round(27 + t * 55);
        raw[idx + 1] = Math.round(75 + t * 88);
        raw[idx + 2] = Math.round(168 + t * 76);
        raw[idx + 3] = 255;
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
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

// Copy 128x128 store icon to store-assets/
fs.mkdirSync(storeAssetsDir, { recursive: true });
fs.copyFileSync(path.join(iconsDir, 'icon-128.png'), path.join(storeAssetsDir, 'store-icon-128.png'));

// Automated Chrome Web Store MV3 Validation
const manifestPath = path.join(outDir, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const errors = [];

if (manifest.manifest_version !== 3) errors.push('manifest_version must be 3');
if (!manifest.name || manifest.name.length > 75) errors.push(`name exceeds 75 chars (${manifest.name?.length})`);
if (!manifest.description || manifest.description.length > 132) {
  errors.push(`description exceeds 132 chars (${manifest.description?.length})`);
}
for (const [sz, relPath] of Object.entries(manifest.icons || {})) {
  if (!fs.existsSync(path.join(outDir, relPath))) {
    errors.push(`Missing icon file for size ${sz}: ${relPath}`);
  }
}
for (const htmlFile of ['index.html', 'popup.html']) {
  const html = fs.readFileSync(path.join(outDir, htmlFile), 'utf8');
  if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(html)) {
    errors.push(`Inline <script> detected in ${htmlFile} (blocked by MV3 CSP)`);
  }
}

if (errors.length > 0) {
  console.error('Chrome Web Store MV3 validation failed:\n - ' + errors.join('\n - '));
  process.exit(1);
}

// Build upload-ready Chrome Web Store ZIP
fs.mkdirSync(releaseDir, { recursive: true });
const zipName = `action-chrome-extension-v${manifest.version}.zip`;
const zipPath = path.join(releaseDir, zipName);
if (fs.existsSync(zipPath)) fs.rmSync(zipPath, { force: true });

try {
  execFileSync('zip', ['-r', '-q', zipPath, '.'], { cwd: outDir });
  const stat = fs.statSync(zipPath);
  console.log(`Chrome Web Store MV3 validation: PASSED`);
  console.log(`Unpacked extension: ${outDir}`);
  console.log(`Store upload ZIP:   ${zipPath} (${(stat.size / 1024).toFixed(1)} KB)`);
} catch (err) {
  console.warn('Warning: zip CLI unavailable; unpacked extension built cleanly at:', outDir);
}

/**
 * Generates crisp anti-aliased PNG icons for Chrome Extension (16, 32, 48, 128)
 * using zero external dependencies (Node built-in zlib + fs).
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZES = [16, 32, 48, 128];
const OUT_DIR = path.resolve(process.cwd(), 'icons');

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

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter none
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function blend(dst, idx, r, g, b, a) {
  const alpha = Math.max(0, Math.min(1, a));
  const inv = 1 - alpha;
  dst[idx] = Math.round(r * alpha + dst[idx] * inv);
  dst[idx + 1] = Math.round(g * alpha + dst[idx + 1] * inv);
  dst[idx + 2] = Math.round(b * alpha + dst[idx + 2] * inv);
  dst[idx + 3] = Math.round(255 * (alpha + (dst[idx + 3] / 255) * inv));
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const aa = 1.15 / size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Normalized coords in [-1, 1]
      const nx = ((x + 0.5) / size) * 2 - 1;
      const ny = ((y + 0.5) / size) * 2 - 1;
      const idx = (y * size + x) * 4;

      // Outer rounded dark obsidian square
      const boxDist = sdRoundedBox(nx, ny, 0.92, 0.92, 0.36);
      const boxAlpha = Math.max(0, Math.min(1, 0.5 - boxDist / (aa * 2)));

      if (boxAlpha > 0) {
        // Pure monochrome obsidian tile (#090909 -> #141414) matching ihatepdf.cv aesthetic
        const grad = (nx + ny + 2) / 4;
        const bgVal = 9 + grad * 11;
        blend(rgba, idx, bgVal, bgVal, bgVal, boxAlpha);

        // Crisp subtle monochrome hairline bevel border
        const borderDist = Math.abs(boxDist + 0.045) - 0.022;
        const borderAlpha = Math.max(0, Math.min(1, 0.5 - borderDist / (aa * 2))) * 0.35 * boxAlpha;
        if (borderAlpha > 0) {
          blend(rgba, idx, 250, 250, 250, borderAlpha);
        }
      }

      // Draw crisp code chevron "<" on left + stark white git branch on right
      const stroke = 0.085;

      // Left chevron '<'
      const d1 = distToSegment(nx, ny, -0.22, -0.34, -0.56, 0.0);
      const d2 = distToSegment(nx, ny, -0.56, 0.0, -0.22, 0.34);
      const chevronDist = Math.min(d1, d2) - stroke;
      const chevronAlpha = Math.max(0, Math.min(1, 0.5 - chevronDist / (aa * 2)));
      if (chevronAlpha > 0) {
        blend(rgba, idx, 250, 250, 250, chevronAlpha);
      }

      // Git vertical trunk + branch on right in crisp white
      const trunk = distToSegment(nx, ny, 0.14, -0.38, 0.14, 0.38);
      const branch = distToSegment(nx, ny, 0.14, 0.14, 0.48, -0.18);
      const gitLineDist = Math.min(trunk, branch) - stroke * 0.85;
      const gitLineAlpha = Math.max(0, Math.min(1, 0.5 - gitLineDist / (aa * 2)));
      if (gitLineAlpha > 0) {
        blend(rgba, idx, 212, 212, 212, gitLineAlpha);
      }

      // Commit nodes: two pure white, one functional live-green (#22c55e) branch head
      const nodes = [
        [0.14, -0.38, 250, 250, 250],
        [0.14, 0.38, 250, 250, 250],
        [0.48, -0.18, 34, 197, 94],
      ];
      for (const [cx, cy, nr, ng, nb] of nodes) {
        const nd = Math.hypot(nx - cx, ny - cy);
        const outerA = Math.max(0, Math.min(1, 0.5 - (nd - 0.145) / (aa * 2)));
        if (outerA > 0) {
          blend(rgba, idx, nr, ng, nb, outerA);
        }
        const innerA = Math.max(0, Math.min(1, 0.5 - (nd - 0.062) / (aa * 2)));
        if (innerA > 0) {
          blend(rgba, idx, 10, 10, 10, innerA);
        }
      }
    }
  }

  return encodePNG(size, size, rgba);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const size of SIZES) {
  const png = renderIcon(size);
  const outPath = path.join(OUT_DIR, `icon${size}.png`);
  fs.writeFileSync(outPath, png);
  console.log(`Generated ${outPath} (${png.length} bytes)`);
}

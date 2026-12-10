import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function createPng(width, height, renderPixel) {
  const stride = width * 4 + 1;
  const rawData = Buffer.alloc(stride * height);

  for (let y = 0; y < height; y++) {
    const rowOffset = y * stride;
    rawData[rowOffset] = 0; // Filter type 0 (None)
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = renderPixel(x, y, width, height);
      const pxOffset = rowOffset + 1 + x * 4;
      rawData[pxOffset] = r;
      rawData[pxOffset + 1] = g;
      rawData[pxOffset + 2] = b;
      rawData[pxOffset + 3] = a;
    }
  }

  const compressed = zlib.deflateSync(rawData);

  function makeChunk(type, data) {
    const typeBuf = Buffer.from(type, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);

    const crcBuf = Buffer.alloc(4);
    let crc = crc32(Buffer.concat([typeBuf, data]));
    crcBuf.writeUInt32BE(crc >>> 0, 0);

    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
  }

  function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8;
  ihdrData[9] = 6;
  ihdrData[10] = 0;
  ihdrData[11] = 0;
  ihdrData[12] = 0;

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrChunk = makeChunk('IHDR', ihdrData);
  const idatChunk = makeChunk('IDAT', compressed);
  const iendChunk = makeChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

// ---- Logo Amee (2026-12-10, bản 2): chữ "A" đầu tròn hình vòm cầu, xanh chanh trên ô gần đen. ----
// Toạ độ trong khung 128×128 — phải khớp SVG bên dưới và src/components/AmeeLogo.tsx.
const TILE = [17, 17, 19];         // #111113
const INK = [200, 241, 105];       // #C8F169
function insideLogo(px, py) {
  // ô nền: hình chữ nhật bo góc 6..122, bán kính 28
  const qx = Math.abs(px - 64) - (58 - 28), qy = Math.abs(py - 64) - (58 - 28);
  const tileD = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 28;
  if (tileD > 0) return 0;
  // vòm: chân x 30..98 từ y 58 xuống 96, đỉnh nửa tròn tâm (64,58) bán kính 34; lòng vòm bán kính 18, chân trong x 46..82
  const d = Math.hypot(px - 64, py - 58);
  const outer = py <= 96 && (py >= 58 ? px >= 30 && px <= 98 : d <= 34);
  const inner = py >= 58 ? px > 46 && px < 82 : d < 18;
  const arch = outer && !inner;
  // thanh ngang: x 46..82, y 66..78
  const bar = px >= 46 && px <= 82 && py >= 66 && py <= 78;
  return arch || bar ? 2 : 1;
}
function renderBrandPixel(x, y, w, h) {
  // siêu lấy mẫu 4×4 để khử răng cưa
  let tile = 0, ink = 0; const N = 4;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const px = (x + (i + 0.5) / N) / w * 128, py = (y + (j + 0.5) / N) / h * 128;
    const v = insideLogo(px, py);
    if (v >= 1) tile++;
    if (v === 2) ink++;
  }
  const cov = tile / (N * N);
  if (!cov) return [0, 0, 0, 0];
  const t = tile ? ink / tile : 0;
  const c = TILE.map((v, k) => Math.round(v * (1 - t) + INK[k] * t));
  return [c[0], c[1], c[2], Math.round(cov * 255)];
}

function createIco(pngBuffers) {
  // pngBuffers: array of { width, height, buffer }
  const count = pngBuffers.length;
  const headerLen = 6;
  const dirEntryLen = 16;
  let offset = headerLen + count * dirEntryLen;

  const header = Buffer.alloc(headerLen);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = icon
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  for (const item of pngBuffers) {
    const entry = Buffer.alloc(dirEntryLen);
    entry.writeUInt8(item.width >= 256 ? 0 : item.width, 0);
    entry.writeUInt8(item.height >= 256 ? 0 : item.height, 1);
    entry.writeUInt8(0, 2); // color count
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(item.buffer.length, 8); // bytes in resource
    entry.writeUInt32LE(offset, 12); // image offset
    dirEntries.push(entry);
    offset += item.buffer.length;
  }

  return Buffer.concat([header, ...dirEntries, ...pngBuffers.map(p => p.buffer)]);
}

const sizes = [16, 32, 48, 64, 128, 256];
const extIconDir = path.resolve('extension/icons');
const publicDir = path.resolve('public');
const buildDir = path.resolve('build');

fs.mkdirSync(extIconDir, { recursive: true });
fs.mkdirSync(publicDir, { recursive: true });
fs.mkdirSync(buildDir, { recursive: true });

const pngImages = [];
for (const size of sizes) {
  const png = createPng(size, size, renderBrandPixel);
  if ([16, 32, 48, 128].includes(size)) {
    fs.writeFileSync(path.join(extIconDir, `icon${size}.png`), png);
  }
  fs.writeFileSync(path.join(publicDir, `icon${size}.png`), png);
  pngImages.push({ width: size, height: size, buffer: png });
}
fs.copyFileSync(path.join(publicDir, 'icon48.png'), path.join(publicDir, 'favicon.png'));

const icoBuffer = createIco(pngImages);
fs.writeFileSync(path.join(buildDir, 'icon.ico'), icoBuffer);
fs.writeFileSync(path.join(publicDir, 'icon.ico'), icoBuffer);

const svgContent = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="100%" height="100%">
  <rect x="6" y="6" width="116" height="116" rx="28" fill="#111113"/>
  <path d="M30 96 V58 A34 34 0 0 1 98 58 V96 H82 V58 A18 18 0 0 0 46 58 V96 Z" fill="#C8F169"/>
  <rect x="46" y="66" width="36" height="12" fill="#C8F169"/>
</svg>`;

fs.writeFileSync(path.join(extIconDir, 'icon.svg'), svgContent, 'utf8');
fs.writeFileSync(path.join(publicDir, 'favicon.svg'), svgContent, 'utf8');

console.log('Icons and icon.ico generated successfully!');

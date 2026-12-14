import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePNG(buffer) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < 8; i++) {
    if (buffer[i] !== sig[i]) throw new Error('Invalid PNG signature');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  const idatChunks = [];

  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(`Unsupported PNG format bitDepth=${bitDepth} colorType=${colorType}`);
  }

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const rgba = Buffer.alloc(width * height * 4);
  const prevRow = Buffer.alloc(stride);
  const currRow = Buffer.alloc(stride);

  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];

    for (let i = 0; i < stride; i++) {
      const x = raw[rowStart + 1 + i];
      const a = i >= bpp ? currRow[i - bpp] : 0;
      const b = prevRow[i];
      const c = i >= bpp ? prevRow[i - bpp] : 0;

      if (filter === 0) currRow[i] = x;
      else if (filter === 1) currRow[i] = (x + a) & 0xff;
      else if (filter === 2) currRow[i] = (x + b) & 0xff;
      else if (filter === 3) currRow[i] = (x + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) currRow[i] = (x + paethPredictor(a, b, c)) & 0xff;
      else throw new Error(`Unsupported PNG filter ${filter}`);
    }

    currRow.copy(prevRow);

    for (let x = 0; x < width; x++) {
      const srcIdx = x * bpp;
      const dstIdx = (y * width + x) * 4;
      rgba[dstIdx] = currRow[srcIdx];
      rgba[dstIdx + 1] = currRow[srcIdx + 1];
      rgba[dstIdx + 2] = currRow[srcIdx + 2];
      rgba[dstIdx + 3] = bpp === 4 ? currRow[srcIdx + 3] : 255;
    }
  }

  return { width, height, rgba };
}

function sampleBilinear(src, sx, sy) {
  const x0 = Math.max(0, Math.min(src.width - 1, Math.floor(sx)));
  const y0 = Math.max(0, Math.min(src.height - 1, Math.floor(sy)));
  const x1 = Math.max(0, Math.min(src.width - 1, x0 + 1));
  const y1 = Math.max(0, Math.min(src.height - 1, y0 + 1));
  const fx = sx - x0;
  const fy = sy - y0;

  const out = [0, 0, 0, 0];
  const i00 = (y0 * src.width + x0) * 4;
  const i10 = (y0 * src.width + x1) * 4;
  const i01 = (y1 * src.width + x0) * 4;
  const i11 = (y1 * src.width + x1) * 4;

  for (let c = 0; c < 4; c++) {
    const top = src.rgba[i00 + c] * (1 - fx) + src.rgba[i10 + c] * fx;
    const bot = src.rgba[i01 + c] * (1 - fx) + src.rgba[i11 + c] * fx;
    out[c] = top * (1 - fy) + bot * fy;
  }
  return out;
}

function resizeIcon(src, targetSize, { paddedBg = false, scale = 1 } = {}) {
  const out = Buffer.alloc(targetSize * targetSize * 4);
  // Deep midnight navy matching the user's squircle emblem background (#01103B)
  const bgR = 1;
  const bgG = 16;
  const bgB = 59;

  for (let y = 0; y < targetSize; y++) {
    for (let x = 0; x < targetSize; x++) {
      const idx = (y * targetSize + x) * 4;
      const nx = (x + 0.5) / targetSize;
      const ny = (y + 0.5) / targetSize;

      const u = (nx - 0.5) / scale + 0.5;
      const v = (ny - 0.5) / scale + 0.5;

      if (u < 0 || u > 1 || v < 0 || v > 1) {
        out[idx] = paddedBg ? bgR : 0;
        out[idx + 1] = paddedBg ? bgG : 0;
        out[idx + 2] = paddedBg ? bgB : 0;
        out[idx + 3] = paddedBg ? 255 : 0;
        continue;
      }

      const sx = u * (src.width - 1);
      const sy = v * (src.height - 1);
      const [r, g, b, a] = sampleBilinear(src, sx, sy);

      if (paddedBg) {
        const alpha = a / 255;
        out[idx] = Math.round(r * alpha + bgR * (1 - alpha));
        out[idx + 1] = Math.round(g * alpha + bgG * (1 - alpha));
        out[idx + 2] = Math.round(b * alpha + bgB * (1 - alpha));
        out[idx + 3] = 255;
      } else {
        out[idx] = Math.round(r);
        out[idx + 1] = Math.round(g);
        out[idx + 2] = Math.round(b);
        out[idx + 3] = Math.round(a);
      }
    }
  }
  return encodePNG(targetSize, targetSize, out);
}

function encodeICO(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = icon
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let offset = 6 + entries.length * 16;

  for (const { size, png } of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = size >= 256 ? 0 : size;
    dir[1] = size >= 256 ? 0 : size;
    dir[2] = 0; // palette
    dir[3] = 0; // reserved
    dir.writeUInt16LE(1, 4); // color planes
    dir.writeUInt16LE(32, 6); // bpp
    dir.writeUInt32LE(png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.png)]);
}

const sourcePath = path.join('public', 'assets', 'aistudio', 'Untitled-256_3b120be7.png');
const sourcePng = decodePNG(fs.readFileSync(sourcePath));

fs.mkdirSync('public', { recursive: true });
fs.mkdirSync(path.join('extension', 'icons'), { recursive: true });

const icon16 = resizeIcon(sourcePng, 16);
const icon32 = resizeIcon(sourcePng, 32);

fs.writeFileSync('public/pwa-192x192.png', resizeIcon(sourcePng, 192));
fs.writeFileSync('public/pwa-512x512.png', resizeIcon(sourcePng, 512));
fs.writeFileSync('public/pwa-maskable-512x512.png', resizeIcon(sourcePng, 512, { paddedBg: true, scale: 0.78 }));
fs.writeFileSync('public/apple-touch-icon.png', resizeIcon(sourcePng, 180, { paddedBg: true, scale: 0.84 }));
fs.writeFileSync('public/favicon.ico', encodeICO([{ size: 16, png: icon16 }, { size: 32, png: icon32 }]));

fs.writeFileSync(path.join('extension', 'icons', 'icon16.png'), icon16);
fs.writeFileSync(path.join('extension', 'icons', 'icon48.png'), resizeIcon(sourcePng, 48));
fs.writeFileSync(path.join('extension', 'icons', 'icon128.png'), resizeIcon(sourcePng, 128));

console.log(`Generated PWA, ICO & extension icons from ${sourcePath} (${sourcePng.width}x${sourcePng.height}).`);

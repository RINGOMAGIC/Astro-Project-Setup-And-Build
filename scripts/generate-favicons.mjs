#!/usr/bin/env node
/**
 * ASKD AI Report - 「A」モノグラム ファビコン一式生成スクリプト (scripts/generate-favicons.mjs)
 *
 * 外部ネイティブパッケージ（sharp / canvas 等）を一切使用せず、
 * Node.js 標準モジュール（node:fs, node:path, node:zlib）のみで
 * 4x スーパーサンプリング（16サンプル/px アンチエイリアス）による高品質ラスタライズを行い、
 * 以下の4ファイルを public/ 直下へ出力します：
 *   1. public/favicon.svg
 *   2. public/favicon-48x48.png (48x48)
 *   3. public/apple-touch-icon.png (180x180, 非透過全面 #0f172a 背景)
 *   4. public/favicon.ico (16x16, 32x32, 48x48 マルチサイズPNG格納ICO)
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

// カラーパレット (RGBA)
const COL_NAVY = [15, 23, 42, 255];      // #0f172a (背景ダークネイビー)
const COL_BORDER = [30, 58, 138, 255];   // #1e3a8a (内側1pxディープブルー枠)
const COL_WHITE = [255, 255, 255, 255];  // #ffffff (「A」メインシェブロン)
const COL_AMBER = [217, 119, 6, 255];    // #d97706 (「A」クロスバーアクセント)

/**
 * 1. ベクター SVG 定義 (viewBox="0 0 64 64")
 */
const SVG_CONTENT = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <rect x="0" y="0" width="64" height="64" rx="13" fill="#0f172a"/>
  <rect x="1.5" y="1.5" width="61" height="61" rx="11.5" fill="none" stroke="#1e3a8a" stroke-width="1.5"/>
  <polygon points="27.2,11 36.8,11 51.5,52 41.8,52 32,23.2 22.2,52 12.5,52" fill="#ffffff"/>
  <polygon points="23.2,35.5 40.8,35.5 43.4,43 20.6,43" fill="#d97706"/>
</svg>
`;

/**
 * 点 (x, y) が角丸正方形 [x0, y0, w, h, r] の内部にあるか判定
 */
function insideRoundedRect(x, y, x0, y0, w, h, r) {
  if (x < x0 || x > x0 + w || y < y0 || y > y0 + h) return false;
  const cx = Math.max(x0 + r, Math.min(x, x0 + w - r));
  const cy = Math.max(y0 + r, Math.min(y, y0 + h - r));
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

/**
 * 点 (x, y) が多角形 poly ([[x0,y0], [x1,y1], ...]) の内部にあるか判定 (Ray-casting)
 */
function insidePolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    const intersect = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

// 64x64 座標系でのポリゴン定義（SVGと完全一致）
const POLY_CHEVRON_A = [
  [27.2, 11.0],
  [36.8, 11.0],
  [51.5, 52.0],
  [41.8, 52.0],
  [32.0, 23.2],
  [22.2, 52.0],
  [12.5, 52.0],
];

const POLY_CROSSBAR = [
  [23.2, 35.5],
  [40.8, 35.5],
  [43.4, 43.0],
  [20.6, 43.0],
];

/**
 * 64x64 正規化座標 (ux, uy) におけるサンプル色を返す
 * @param {number} ux 0..64
 * @param {number} uy 0..64
 * @param {boolean} fullBleed true の場合は角丸透過せず全面を #0f172a で塗る (apple-touch-icon用)
 */
function samplePoint64(ux, uy, fullBleed = false) {
  if (!fullBleed) {
    if (!insideRoundedRect(ux, uy, 0, 0, 64, 64, 13)) {
      return [0, 0, 0, 0];
    }
  }

  // アンバーの横棒（最前面）
  if (insidePolygon(ux, uy, POLY_CROSSBAR)) {
    return COL_AMBER;
  }

  // 白の「A」シェブロン
  if (insidePolygon(ux, uy, POLY_CHEVRON_A)) {
    return COL_WHITE;
  }

  // 内側ディープブルー枠 (#1e3a8a)
  if (!fullBleed) {
    const inOuterBorder = insideRoundedRect(ux, uy, 0.8, 0.8, 62.4, 62.4, 12.2);
    const inInnerFill = insideRoundedRect(ux, uy, 2.3, 2.3, 59.4, 59.4, 10.7);
    if (inOuterBorder && !inInnerFill) {
      return COL_BORDER;
    }
  } else {
    const inOuterBorder = insideRoundedRect(ux, uy, 2.0, 2.0, 60.0, 60.0, 10.0);
    const inInnerFill = insideRoundedRect(ux, uy, 3.2, 3.2, 57.6, 57.6, 8.8);
    if (inOuterBorder && !inInnerFill) {
      return COL_BORDER;
    }
  }

  return COL_NAVY;
}

/**
 * 4x4 スーパーサンプリングで指定サイズ (size x size) の RGBA バッファを生成
 */
function renderIconRgba(size, { fullBleed = false } = {}) {
  const buf = Buffer.alloc(size * size * 4);
  const grid = 4; // 4x4 = 16サブピクセル
  const scale = 64 / size;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;

      for (let sy = 0; sy < grid; sy++) {
        const uy = (py + (sy + 0.5) / grid) * scale;
        for (let sx = 0; sx < grid; sx++) {
          const ux = (px + (sx + 0.5) / grid) * scale;
          const [r, g, b, a] = samplePoint64(ux, uy, fullBleed);
          // ストレートアルファ合成用の重み付け加算
          const alphaNorm = a / 255;
          rSum += r * alphaNorm;
          gSum += g * alphaNorm;
          bSum += b * alphaNorm;
          aSum += a;
        }
      }

      const samples = grid * grid;
      const outA = Math.round(aSum / samples);
      let outR = 0, outG = 0, outB = 0;
      if (outA > 0) {
        const totalAlphaNorm = aSum / 255;
        outR = Math.min(255, Math.round(rSum / totalAlphaNorm));
        outG = Math.min(255, Math.round(gSum / totalAlphaNorm));
        outB = Math.min(255, Math.round(bSum / totalAlphaNorm));
      }

      const idx = (py * size + px) * 4;
      buf[idx] = outR;
      buf[idx + 1] = outG;
      buf[idx + 2] = outB;
      buf[idx + 3] = outA;
    }
  }
  return buf;
}

/**
 * CRC32 計算テーブルとチャンクエンコーダ（PNG生成用）
 */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * RGBA バッファから正規の PNG バイナリを生成
 */
function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth: 8
  ihdr[9] = 6;  // color type: 6 (RGBA)
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  // 各スキャンライン先頭に filter byte (0 = None) を付加
  const stride = width * 4;
  const rawData = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    rawData[y * (stride + 1)] = 0;
    rgba.copy(rawData, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(rawData, { level: 9 });

  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * 複数の PNG バッファからマルチサイズ ICO バイナリを生成
 * @param {Array<{size: number, png: Buffer}>} entries
 */
function encodeMultiSizeIco(entries) {
  const count = entries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);     // Reserved
  header.writeUInt16LE(1, 2);     // Type: 1 (ICO)
  header.writeUInt16LE(count, 4); // Image count

  const dirEntries = [];
  let offset = 6 + count * 16;

  for (const item of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = item.size >= 256 ? 0 : item.size; // Width
    dir[1] = item.size >= 256 ? 0 : item.size; // Height
    dir[2] = 0;                                // Palette count
    dir[3] = 0;                                // Reserved
    dir.writeUInt16LE(1, 4);                   // Color planes
    dir.writeUInt16LE(32, 6);                  // Bits per pixel
    dir.writeUInt32LE(item.png.length, 8);     // Size of image data
    dir.writeUInt32LE(offset, 12);             // Offset of image data
    dirEntries.push(dir);
    offset += item.png.length;
  }

  return Buffer.concat([
    header,
    ...dirEntries,
    ...entries.map((e) => e.png),
  ]);
}

function main() {
  fs.mkdirSync(PUBLIC_DIR, { recursive: true });

  // 1. public/favicon.svg
  const svgPath = path.join(PUBLIC_DIR, 'favicon.svg');
  fs.writeFileSync(svgPath, SVG_CONTENT, 'utf-8');

  // 2. 16x16, 32x32, 48x48 PNG生成
  const png16 = encodePng(16, 16, renderIconRgba(16, { fullBleed: false }));
  const png32 = encodePng(32, 32, renderIconRgba(32, { fullBleed: false }));
  const png48 = encodePng(48, 48, renderIconRgba(48, { fullBleed: false }));

  const png48Path = path.join(PUBLIC_DIR, 'favicon-48x48.png');
  fs.writeFileSync(png48Path, png48);

  // 3. public/apple-touch-icon.png (180x180, 全面 #0f172a 背景)
  const png180 = encodePng(180, 180, renderIconRgba(180, { fullBleed: true }));
  const applePath = path.join(PUBLIC_DIR, 'apple-touch-icon.png');
  fs.writeFileSync(applePath, png180);

  // 4. public/favicon.ico (16x16, 32x32, 48x48 マルチサイズICO)
  const icoBuf = encodeMultiSizeIco([
    { size: 16, png: png16 },
    { size: 32, png: png32 },
    { size: 48, png: png48 },
  ]);
  const icoPath = path.join(PUBLIC_DIR, 'favicon.ico');
  fs.writeFileSync(icoPath, icoBuf);

  console.log('Generated favicons successfully:');
  for (const p of [svgPath, png48Path, applePath, icoPath]) {
    const stat = fs.statSync(p);
    console.log(`  - ${path.relative(process.cwd(), p)}: ${stat.size} bytes`);
  }
}

main();

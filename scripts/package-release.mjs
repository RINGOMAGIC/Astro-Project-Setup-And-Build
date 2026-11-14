#!/usr/bin/env node
/**
 * Unix / Apache レンタルサーバー向け デプロイ用ZIP生成＆検証スクリプト
 *
 * - Windows の Compress-Archive を使わず、Node.js 標準の fs / zlib のみで標準ZIPフォーマットを生成
 * - ZIP内の全エントリパスを `/`（フォワードスラッシュ）に統一
 * - UTF-8 ファイル名フラグ (Bit 11: 0x0800) を付与し、日本語画像ファイル名の文字化けを防止
 * - フル版 `deploy-release.zip`（wp-content/ 含む）と、軽量版 `deploy-code.zip`（wp-content/ 除外）の2種類を出力
 * - 生成後に ZIP のセントラルディレクトリを解析し、必須ファイル・パス区切りを検証して結果を表示
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const OUTPUT_FULL_ZIP = path.join(ROOT_DIR, 'deploy-release.zip');
const OUTPUT_CODE_ZIP = path.join(ROOT_DIR, 'deploy-code.zip');

// CRC32 計算テーブル
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

/**
 * dist/ 配下のすべてのファイルを再帰的に収集（.htaccess 等のドットファイルを含む）
 */
function collectFiles(baseDir, currentDir = baseDir) {
  const results = [];
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(baseDir, fullPath));
    } else if (entry.isFile()) {
      // 必ずフォワードスラッシュ (/) に変換し、先頭に / や dist/ を付けない
      const relPath = path.relative(baseDir, fullPath).split(path.sep).join('/');
      results.push({ fullPath, entryName: relPath });
    }
  }
  return results;
}

/**
 * 標準ZIPアーカイブを生成する
 */
function createZipArchive(files, outputPath) {
  const localFileChunks = [];
  const centralDirChunks = [];
  let offset = 0;

  for (const file of files) {
    const rawData = fs.readFileSync(file.fullPath);
    const stat = fs.statSync(file.fullPath);
    const { dosTime, dosDate } = toDosDateTime(stat.mtime);

    const nameBuf = Buffer.from(file.entryName, 'utf-8');
    const fileCrc = crc32(rawData);

    // 既に圧縮済みの画像 (.jpg, .png, .webp) は STORE (0)、テキスト系は DEFLATE (8)
    const ext = path.extname(file.entryName).toLowerCase();
    const isPrecompressed = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.zip', '.woff2'].includes(ext);
    const compressedData = isPrecompressed ? rawData : zlib.deflateRawSync(rawData, { level: 9 });
    const compressionMethod = isPrecompressed ? 0 : 8;

    // General purpose bit flag: Bit 11 (0x0800) = UTF-8 filename encoding
    const flags = 0x0800;

    // Local File Header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed to extract (2.0)
    localHeader.writeUInt16LE(flags, 6); // general purpose bit flag (UTF-8)
    localHeader.writeUInt16LE(compressionMethod, 8); // compression method
    localHeader.writeUInt16LE(dosTime, 10); // last mod file time
    localHeader.writeUInt16LE(dosDate, 12); // last mod file date
    localHeader.writeUInt32LE(fileCrc, 14); // crc-32
    localHeader.writeUInt32LE(compressedData.length, 18); // compressed size
    localHeader.writeUInt32LE(rawData.length, 22); // uncompressed size
    localHeader.writeUInt16LE(nameBuf.length, 26); // file name length
    localHeader.writeUInt16LE(0, 28); // extra field length

    localFileChunks.push(localHeader, nameBuf, compressedData);

    // Central Directory File Header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // signature
    centralHeader.writeUInt16LE(0x0314, 4); // version made by: Unix (3), v2.0 (20)
    centralHeader.writeUInt16LE(20, 6); // version needed to extract
    centralHeader.writeUInt16LE(flags, 8); // general purpose bit flag (UTF-8)
    centralHeader.writeUInt16LE(compressionMethod, 10); // compression method
    centralHeader.writeUInt16LE(dosTime, 12); // last mod file time
    centralHeader.writeUInt16LE(dosDate, 14); // last mod file date
    centralHeader.writeUInt32LE(fileCrc, 16); // crc-32
    centralHeader.writeUInt32LE(compressedData.length, 20); // compressed size
    centralHeader.writeUInt32LE(rawData.length, 24); // uncompressed size
    centralHeader.writeUInt16LE(nameBuf.length, 28); // file name length
    centralHeader.writeUInt16LE(0, 30); // extra field length
    centralHeader.writeUInt16LE(0, 32); // file comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal file attributes
    // Unix file permissions: 0644 (-rw-r--r--) => (0o100644 << 16) >>> 0
    centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38); // external file attributes
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralDirChunks.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + compressedData.length;
  }

  const centralDirBuffer = Buffer.concat(centralDirChunks);

  // End of Central Directory Record (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // signature
  eocd.writeUInt16LE(0, 4); // number of this disk
  eocd.writeUInt16LE(0, 6); // disk where central directory starts
  eocd.writeUInt16LE(files.length, 8); // number of central directory records on this disk
  eocd.writeUInt16LE(files.length, 10); // total number of central directory records
  eocd.writeUInt32LE(centralDirBuffer.length, 12); // size of central directory
  eocd.writeUInt32LE(offset, 16); // offset of start of central directory
  eocd.writeUInt16LE(0, 20); // comment length

  const finalZipBuffer = Buffer.concat([...localFileChunks, centralDirBuffer, eocd]);
  fs.writeFileSync(outputPath, finalZipBuffer);
  return finalZipBuffer.length;
}

/**
 * 生成されたZIPバイナリのセントラルディレクトリを直接読み取ってエントリ一覧を検証する
 */
function verifyZipEntries(zipPath) {
  const buf = fs.readFileSync(zipPath);

  // 末尾から End of Central Directory (0x06054b50) を探す
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('EOCD シグネチャが見つかりません（不正なZIPファイル）');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  const entries = [];
  let ptr = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    const sig = buf.readUInt32LE(ptr);
    if (sig !== 0x02014b50) {
      throw new Error(`Central Directory シグネチャ不正 (offset=${ptr})`);
    }
    const compressedSize = buf.readUInt32LE(ptr + 20);
    const uncompressedSize = buf.readUInt32LE(ptr + 24);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);

    const name = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf-8');
    entries.push({ name, compressedSize, uncompressedSize });
    ptr += 46 + nameLen + extraLen + commentLen;
  }

  if (ptr !== cdOffset + cdSize) {
    throw new Error('Central Directory のサイズが一致しません');
  }

  return entries;
}

function scanDistForProhibitedTerms(allFiles) {
  const targetExts = new Set(['.html', '.xml', '.svg']);
  const targetFiles = allFiles.filter((f) => targetExts.has(path.extname(f.entryName).toLowerCase()));

  const prohibitedTerms = [
    '天野',
    '昌彦',
    '雅彦',
    'Masahiko',
    'Amano',
    'amano',
    'DCR',
    '第一コンピュータリソース',
    '日本IBM',
    'アイ・ビー・エム',
    '日立製作所',
    '大阪ガス',
    '神戸市役所',
    '福岡県庁',
    '長菱ソフトウェア',
    'NTTデータMHI',
    '長崎自動車',
    '長崎バス',
    'ココウォーク',
    'エヌタス',
    '太洋技研',
    'ringomagic.sakuraweb.com',
    'linkedin.com',
  ];

  const violations = [];
  for (const file of targetFiles) {
    const content = fs.readFileSync(file.fullPath, 'utf-8');
    const matched = prohibitedTerms.filter((term) => content.includes(term));
    if (matched.length > 0) {
      violations.push({ entryName: file.entryName, matched });
    }
  }

  console.log(`[PII・固有社名 残存スキャン検証 (対象: dist/ 内 HTML・XML・SVG 全 ${targetFiles.length} ファイル)]`);
  console.log(`  検査対象ワード (${prohibitedTerms.length} 件): ${prohibitedTerms.join(', ')}`);
  console.log(`  検出件数: ${violations.length} 件`);
  if (violations.length > 0) {
    console.error(`[package-release] 個人情報または固有社名が検出されました:`, violations);
    process.exit(1);
  }
  console.log(`  ✔ 証明完了: 全 ${targetFiles.length} ファイルにおいて個人名・固有社名の残存は 0 件です。\n`);
}

function main() {
  if (!fs.existsSync(DIST_DIR)) {
    console.error(`[package-release] エラー: dist/ ディレクトリが存在しません。先に npm run build を実行してください。`);
    process.exit(1);
  }

  const allFiles = collectFiles(DIST_DIR).sort((a, b) => a.entryName.localeCompare(b.entryName));
  scanDistForProhibitedTerms(allFiles);
  const codeOnlyFiles = allFiles.filter((f) => !f.entryName.startsWith('wp-content/'));

  const fullZipBytes = createZipArchive(allFiles, OUTPUT_FULL_ZIP);
  const codeZipBytes = createZipArchive(codeOnlyFiles, OUTPUT_CODE_ZIP);

  console.log(`\n============================================================`);
  console.log(`[1] フル版 (バックアップ用): ${OUTPUT_FULL_ZIP}`);
  console.log(`    サイズ: ${(fullZipBytes / 1024).toFixed(1)} KB (${fullZipBytes.toLocaleString()} bytes) / 収録: ${allFiles.length} 件`);
  console.log(`[2] 軽量版 (wp-content/除外): ${OUTPUT_CODE_ZIP}`);
  console.log(`    サイズ: ${(codeZipBytes / 1024).toFixed(1)} KB (${codeZipBytes.toLocaleString()} bytes) / 収録: ${codeOnlyFiles.length} 件`);
  console.log(`============================================================\n`);

  // 軽量版 (deploy-code.zip) とフル版 (deploy-release.zip) の検証
  const codeEntries = verifyZipEntries(OUTPUT_CODE_ZIP);
  const codeEntryNames = codeEntries.map((e) => e.name);
  const codeEntrySet = new Set(codeEntryNames);

  const backslashEntries = codeEntryNames.filter((n) => n.includes('\\'));
  const distPrefixedEntries = codeEntryNames.filter((n) => n.startsWith('dist/') || n.startsWith('/'));
  const wpContentLeaked = codeEntryNames.filter((n) => n.startsWith('wp-content/'));

  const requiredExactFiles = [
    '.htaccess',
    'ads.txt',
    'index.html',
    '404.html',
    'profile.html',
    'privacy.html',
    'contact.html',
    'simulation.html',
    'sitemap-index.xml',
    'sitemap-0.xml',
    'archives/270.html',
    'sim/ai_business_model_diagram.html',
    'sim/ai_payment_simulator.html',
  ];

  const missingFiles = requiredExactFiles.filter((req) => !codeEntrySet.has(req));

  console.log(`[deploy-code.zip 収録エントリ一覧 (${codeEntries.length} 件)]`);
  for (const e of codeEntries) {
    console.log(`  ✔ ${e.name} (圧縮後 ${e.compressedSize.toLocaleString()} B / 元 ${e.uncompressedSize.toLocaleString()} B)`);
  }

  if (
    backslashEntries.length > 0 ||
    distPrefixedEntries.length > 0 ||
    wpContentLeaked.length > 0 ||
    missingFiles.length > 0
  ) {
    console.error(`[package-release] 検証エラー:`, {
      backslashEntries,
      distPrefixedEntries,
      wpContentLeaked,
      missingFiles,
    });
    process.exit(1);
  }

  console.log(`\n[package-release] 検証完了: deploy-code.zip (${(codeZipBytes / 1024).toFixed(1)} KB) および deploy-release.zip が正常に出力されました。`);
}

main();

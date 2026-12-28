import { deflateRawSync, inflateRawSync } from "node:zlib";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function collectFiles(dir, baseDir = dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...collectFiles(full, baseDir));
    else out.push({ fullPath: full, relPath: relative(baseDir, full).split(sep).join("/") });
  }
  return out;
}

export function createZipFromDir(sourceDir) {
  const files = collectFiles(sourceDir);
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const f of files) {
    const nameBuf = Buffer.from(f.relPath, "utf8");
    const data = readFileSync(f.fullPath);
    const compressed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0x0021, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x0021, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    localParts.push(localHeader, nameBuf, compressed);
    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralBuf, eocd]);
}

export function inspectZip(zipBuf) {
  const eocd = zipBuf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0 || eocd + 22 > zipBuf.length) throw new Error("Invalid ZIP: EOCD not found");
  const count = zipBuf.readUInt16LE(eocd + 10);
  let off = zipBuf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (zipBuf.readUInt32LE(off) !== 0x02014b50) throw new Error("Invalid ZIP central directory entry");
    const method = zipBuf.readUInt16LE(off + 10);
    const compSize = zipBuf.readUInt32LE(off + 20);
    const expectedSize = zipBuf.readUInt32LE(off + 24);
    const expectedCrc = zipBuf.readUInt32LE(off + 16);
    const nameLen = zipBuf.readUInt16LE(off + 28);
    const extraLen = zipBuf.readUInt16LE(off + 30);
    const commentLen = zipBuf.readUInt16LE(off + 32);
    const localOff = zipBuf.readUInt32LE(off + 42);
    const name = zipBuf.toString("utf8", off + 46, off + 46 + nameLen);
    if (name.includes("\\") || name.startsWith("/") || name.split("/").includes("..")) {
      throw new Error("Unsafe ZIP entry name: " + name);
    }
    const lNameLen = zipBuf.readUInt16LE(localOff + 26);
    const lExtraLen = zipBuf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const raw = zipBuf.subarray(dataStart, dataStart + compSize);
    const data = method === 8 ? inflateRawSync(raw) : raw;
    if (data.length !== expectedSize || crc32(data) !== expectedCrc) {
      throw new Error("ZIP entry CRC/size mismatch: " + name);
    }
    entries.set(name, data);
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

export function packRelease({ sourceDir, version, outDir }) {
  const pkgName = "nju-helper-v" + version;
  mkdirSync(outDir, { recursive: true });
  const zipPath = join(outDir, pkgName + ".zip");
  const zipBuf = createZipFromDir(sourceDir);
  const entries = inspectZip(zipBuf);
  const manifestBuf = entries.get("manifest.json");
  if (!manifestBuf) throw new Error("ZIP must contain manifest.json at archive root");
  const manifest = JSON.parse(manifestBuf.toString("utf8"));
  if (manifest.version !== version) {
    throw new Error("manifest.json version " + manifest.version + " does not match release version " + version);
  }
  writeFileSync(zipPath, zipBuf);
  return { pkgName, zipPath, zipSha256: createHash("sha256").update(zipBuf).digest("hex") };
}

const isMain = process.argv[1] && process.argv[1].endsWith("pack-release.mjs");
if (isMain) {
  const [, , sourceDir, version, outDir] = process.argv;
  if (!sourceDir || !version || !outDir) {
    console.error("Usage: node scripts/pack-release.mjs <source-dir> <version> <out-dir>");
    process.exit(1);
  }
  const result = packRelease({ sourceDir, version, outDir });
  console.log(JSON.stringify({ pkgName: result.pkgName, zipPath: result.zipPath, zipSha256: result.zipSha256 }, null, 2));
}

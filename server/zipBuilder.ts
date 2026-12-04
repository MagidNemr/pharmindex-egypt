import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

export interface ZipEntryInput {
  name: string;
  data: Buffer;
  mtime?: Date;
}

export function buildZipBuffer(entries: ZipEntryInput[]): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanName = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
    const nameBuf = Buffer.from(cleanName, 'utf8');
    const rawData = entry.data;
    const compressed = zlib.deflateRawSync(rawData, { level: 6 });
    const useDeflate = compressed.length < rawData.length;
    const payload = useDeflate ? compressed : rawData;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(rawData);
    const { dosTime, dosDate } = toDosTimeDate(entry.mtime || new Date());

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra len

    localChunks.push(localHeader, nameBuf, payload);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra len
    centralHeader.writeUInt16LE(0, 32); // comment len
    centralHeader.writeUInt16LE(0, 34); // disk start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralChunks.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirBuffer = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // start disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment len

  return Buffer.concat([...localChunks, centralDirBuffer, eocd]);
}

const ALLOWED_ROOT_FILES = new Set([
  'index.html',
  'package.json',
  'package-lock.json',
  'bun.lock',
  'tsconfig.json',
  'vite.config.ts',
  'server.ts',
  'metadata.json',
  '.env.example',
  '.gitignore',
  'README.md',
]);

const ALLOWED_SOURCE_DIRS = ['src', 'server', 'public'];
const FORBIDDEN_EXTENSIONS = new Set(['.db', '.sqlite', '.sqlite3', '.pem', '.key']);

export function collectProjectSourceEntries(projectRoot: string, archivePrefix = 'egyptian-drug-index'): ZipEntryInput[] {
  const resolvedRoot = path.resolve(projectRoot);
  const entries: ZipEntryInput[] = [];
  const maxFiles = 500;
  const maxTotalBytes = 50 * 1024 * 1024;
  let totalBytes = 0;

  const pushFile = (absPath: string, relPath: string) => {
    if (entries.length >= maxFiles) return;
    const normalizedAbs = path.resolve(absPath);
    if (!normalizedAbs.startsWith(resolvedRoot + path.sep)) return;

    const ext = path.extname(normalizedAbs).toLowerCase();
    if (FORBIDDEN_EXTENSIONS.has(ext)) return;

    const stat = fs.lstatSync(normalizedAbs);
    if (stat.isSymbolicLink() || !stat.isFile()) return;
    if (totalBytes + stat.size > maxTotalBytes) return;

    const data = fs.readFileSync(normalizedAbs);
    totalBytes += data.length;
    entries.push({
      name: `${archivePrefix}/${relPath.replace(/\\/g, '/')}`,
      data,
      mtime: stat.mtime,
    });
  };

  for (const fileName of ALLOWED_ROOT_FILES) {
    const candidate = path.resolve(resolvedRoot, fileName);
    if (fs.existsSync(candidate)) {
      pushFile(candidate, fileName);
    }
  }

  const walkDir = (dirAbs: string, dirRel: string) => {
    if (entries.length >= maxFiles) return;
    const normalizedDir = path.resolve(dirAbs);
    if (!normalizedDir.startsWith(resolvedRoot + path.sep)) return;

    const dirents = fs.readdirSync(normalizedDir, { withFileTypes: true });
    for (const dirent of dirents) {
      if (dirent.isSymbolicLink()) continue;
      if (dirent.name.startsWith('.env')) continue;
      if (dirent.name === 'node_modules' || dirent.name === 'dist' || dirent.name === 'dev-dist') continue;

      const childAbs = path.resolve(normalizedDir, dirent.name);
      const childRel = path.posix.join(dirRel, dirent.name);
      if (dirent.isDirectory()) {
        walkDir(childAbs, childRel);
      } else if (dirent.isFile()) {
        pushFile(childAbs, childRel);
      }
    }
  };

  for (const dirName of ALLOWED_SOURCE_DIRS) {
    const dirAbs = path.resolve(resolvedRoot, dirName);
    if (fs.existsSync(dirAbs) && fs.lstatSync(dirAbs).isDirectory()) {
      walkDir(dirAbs, dirName);
    }
  }

  // Also include the synced egypt_drugs.json starter catalog if present (never .db files)
  const jsonCatalog = path.resolve(resolvedRoot, 'data', 'egypt_drugs.json');
  if (fs.existsSync(jsonCatalog)) {
    pushFile(jsonCatalog, 'data/egypt_drugs.json');
  }

  return entries;
}

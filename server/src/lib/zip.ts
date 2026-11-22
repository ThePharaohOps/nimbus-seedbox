import fs from 'node:fs';
import { Readable } from 'node:stream';
import { crc32 } from 'node:zlib';

/**
 * Générateur d'archives ZIP en streaming, sans compression (les médias sont déjà
 * compressés) et sans dépendance. Gère ZIP64 automatiquement pour les fichiers ou archives
 * de plus de 4 Gio, et les noms UTF-8. Rien n'est mis en mémoire : les octets sont lus et
 * envoyés au fil de l'eau, au rythme du client (backpressure).
 */

export interface ZipEntry {
  /** Chemin dans l'archive, séparateur « / », sans « / » initial. */
  name: string;
  /** Chemin absolu du fichier source (absent pour un dossier). */
  absPath?: string;
  isDir: boolean;
  size: number;
  mtime: Date;
}

const U32_MAX = 0xffffffff;
const U16_MAX = 0xffff;
const FLAG_DATA_DESCRIPTOR = 0x0008;
const FLAG_UTF8 = 0x0800;

interface CentralRecord {
  name: Buffer;
  crc: number;
  size: number;
  offset: number;
  time: number;
  date: number;
  isDir: boolean;
  /** Entrée annoncée en ZIP64 dans son en-tête local. */
  large: boolean;
}

function dosDateTime(date: Date): { time: number; date: number } {
  const year = date.getFullYear();
  if (year < 1980) return { time: 0, date: (1 << 5) | 1 };
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((Math.min(year, 2107) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

function u64(value: number): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(value));
  return buf;
}

function localHeader(name: Buffer, time: number, date: number, large: boolean): Buffer {
  // ZIP64 dans l'en-tête local : tailles inconnues (descripteur de données), mais la
  // présence du champ annonce un descripteur aux tailles sur 8 octets.
  const extra = large ? Buffer.concat([Buffer.from([0x01, 0x00, 0x10, 0x00]), u64(0), u64(0)]) : Buffer.alloc(0);
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(large ? 45 : 20, 4);
  header.writeUInt16LE(FLAG_DATA_DESCRIPTOR | FLAG_UTF8, 6);
  header.writeUInt16LE(0, 8); // méthode : stockage
  header.writeUInt16LE(time, 10);
  header.writeUInt16LE(date, 12);
  header.writeUInt32LE(0, 14); // CRC dans le descripteur
  header.writeUInt32LE(large ? U32_MAX : 0, 18);
  header.writeUInt32LE(large ? U32_MAX : 0, 22);
  header.writeUInt16LE(name.length, 26);
  header.writeUInt16LE(extra.length, 28);
  return Buffer.concat([header, name, extra]);
}

function dataDescriptor(crc: number, size: number, large: boolean): Buffer {
  if (large) {
    const buf = Buffer.alloc(24);
    buf.writeUInt32LE(0x08074b50, 0);
    buf.writeUInt32LE(crc, 4);
    buf.writeBigUInt64LE(BigInt(size), 8);
    buf.writeBigUInt64LE(BigInt(size), 16);
    return buf;
  }
  const buf = Buffer.alloc(16);
  buf.writeUInt32LE(0x08074b50, 0);
  buf.writeUInt32LE(crc, 4);
  buf.writeUInt32LE(size, 8);
  buf.writeUInt32LE(size, 12);
  return buf;
}

function centralHeader(record: CentralRecord): Buffer {
  const sizeOverflow = record.large || record.size >= U32_MAX;
  const offsetOverflow = record.offset >= U32_MAX;
  const extraFields: Buffer[] = [];
  if (sizeOverflow) extraFields.push(u64(record.size), u64(record.size));
  if (offsetOverflow) extraFields.push(u64(record.offset));
  const extraBody = Buffer.concat(extraFields);
  const extra = extraBody.length
    ? Buffer.concat([Buffer.from([0x01, 0x00, extraBody.length & 0xff, extraBody.length >> 8]), extraBody])
    : Buffer.alloc(0);
  const zip64 = extra.length > 0;

  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE((3 << 8) | 45, 4); // créé sous UNIX, spécification 4.5
  header.writeUInt16LE(zip64 ? 45 : 20, 6);
  header.writeUInt16LE(FLAG_DATA_DESCRIPTOR | FLAG_UTF8, 8);
  header.writeUInt16LE(0, 10);
  header.writeUInt16LE(record.time, 12);
  header.writeUInt16LE(record.date, 14);
  header.writeUInt32LE(record.crc, 16);
  header.writeUInt32LE(sizeOverflow ? U32_MAX : record.size, 20);
  header.writeUInt32LE(sizeOverflow ? U32_MAX : record.size, 24);
  header.writeUInt16LE(record.name.length, 28);
  header.writeUInt16LE(extra.length, 30);
  header.writeUInt16LE(0, 32); // commentaire
  header.writeUInt16LE(0, 34); // disque
  header.writeUInt16LE(0, 36); // attributs internes
  const mode = record.isDir ? 0o040755 : 0o100644;
  header.writeUInt32LE(((mode << 16) | (record.isDir ? 0x10 : 0)) >>> 0, 38);
  header.writeUInt32LE(offsetOverflow ? U32_MAX : record.offset, 42);
  return Buffer.concat([header, record.name, extra]);
}

function endOfCentralDirectory(count: number, cdSize: number, cdOffset: number): Buffer {
  const parts: Buffer[] = [];
  const zip64 = count >= U16_MAX || cdSize >= U32_MAX || cdOffset >= U32_MAX;
  if (zip64) {
    const record = Buffer.alloc(56);
    record.writeUInt32LE(0x06064b50, 0);
    record.writeBigUInt64LE(44n, 4);
    record.writeUInt16LE((3 << 8) | 45, 12);
    record.writeUInt16LE(45, 14);
    record.writeUInt32LE(0, 16);
    record.writeUInt32LE(0, 20);
    record.writeBigUInt64LE(BigInt(count), 24);
    record.writeBigUInt64LE(BigInt(count), 32);
    record.writeBigUInt64LE(BigInt(cdSize), 40);
    record.writeBigUInt64LE(BigInt(cdOffset), 48);
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(0x07064b50, 0);
    locator.writeUInt32LE(0, 4);
    locator.writeBigUInt64LE(BigInt(cdOffset + cdSize), 8);
    locator.writeUInt32LE(1, 16);
    parts.push(record, locator);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(Math.min(count, U16_MAX), 8);
  end.writeUInt16LE(Math.min(count, U16_MAX), 10);
  end.writeUInt32LE(Math.min(cdSize, U32_MAX), 12);
  end.writeUInt32LE(Math.min(cdOffset, U32_MAX), 16);
  end.writeUInt16LE(0, 20);
  parts.push(end);
  return Buffer.concat(parts);
}

async function* generate(entries: AsyncIterable<ZipEntry> | Iterable<ZipEntry>): AsyncGenerator<Buffer> {
  const central: CentralRecord[] = [];
  let offset = 0;

  for await (const entry of entries) {
    let handle: fs.promises.FileHandle | null = null;
    if (!entry.isDir) {
      if (!entry.absPath) continue;
      try {
        handle = await fs.promises.open(entry.absPath, 'r');
      } catch {
        continue; // fichier disparu entre-temps : on l'ignore plutôt que de corrompre l'archive
      }
    }
    const name = Buffer.from(entry.isDir ? `${entry.name.replace(/\/+$/, '')}/` : entry.name, 'utf8');
    const { time, date } = dosDateTime(entry.mtime);
    const large = !entry.isDir && entry.size >= U32_MAX;
    const headerOffset = offset;

    const header = localHeader(name, time, date, large);
    offset += header.length;
    yield header;

    let crc = 0;
    let written = 0;
    if (handle) {
      try {
        if (entry.size > 0) {
          // On ne lit jamais plus que la taille annoncée : un fichier encore en cours
          // d'écriture ne peut pas désynchroniser l'archive.
          const stream = handle.createReadStream({
            start: 0,
            end: entry.size - 1,
            highWaterMark: 1 << 20,
            autoClose: false,
          });
          for await (const chunk of stream as AsyncIterable<Buffer>) {
            crc = crc32(chunk, crc);
            written += chunk.length;
            offset += chunk.length;
            yield chunk;
          }
        }
      } finally {
        await handle.close();
      }
    }

    const descriptor = dataDescriptor(crc, written, large);
    offset += descriptor.length;
    yield descriptor;

    central.push({ name, crc, size: written, offset: headerOffset, time, date, isDir: entry.isDir, large });
  }

  const cdOffset = offset;
  let cdSize = 0;
  for (const record of central) {
    const header = centralHeader(record);
    cdSize += header.length;
    yield header;
  }
  yield endOfCentralDirectory(central.length, cdSize, cdOffset);
}

export function createZipStream(entries: AsyncIterable<ZipEntry> | Iterable<ZipEntry>): Readable {
  return Readable.from(generate(entries), { objectMode: false, highWaterMark: 1 << 20 });
}

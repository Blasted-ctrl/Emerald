import { Inflate, strFromU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate';

import { Crc32 } from './crc32';
import type { ByteSink, ByteSource } from './types';

/**
 * Streaming ZIP writer and reader.
 *
 * Writing uses fflate's streaming `Zip`, pulling each file in chunks and
 * pushing the output to a sink as it is produced, so memory stays at a few
 * chunks however large the PDFs are. Already-compressed files (PDF, JPEG,
 * PNG) are stored; the database and text are deflated.
 *
 * Reading does not use fflate's streaming `Unzip`: archives written in
 * streaming mode put sizes after the data, and finding the end of a stored
 * entry would mean scanning PDF bytes for a signature. Instead the reader
 * seeks to the central directory at the end of the file, which lists every
 * entry's exact offset, size and CRC, then streams each entry out and checks
 * its CRC.
 */

export const DEFAULT_CHUNK = 1024 * 1024;
/** Classic ZIP (no ZIP64) addresses at most 4 GiB. */
export const MAX_ARCHIVE_BYTES = 0xffffffff - 1024 * 1024;

export type ZipInput =
  | { name: string; bytes: Uint8Array; compress?: boolean }
  | { name: string; size: number; open: () => ByteSource; compress?: boolean };

export type ZipWriteOptions = {
  chunkSize?: number;
  /** Modification time stamped on every entry (epoch ms). */
  mtime?: number;
  /** Called with input bytes consumed so far and the total. */
  onProgress?: (done: number, total: number) => void;
};

export async function writeZip(sink: ByteSink, inputs: readonly ZipInput[], options: ZipWriteOptions = {}): Promise<number> {
  const chunkSize = options.chunkSize ?? DEFAULT_CHUNK;
  const mtime = options.mtime ?? Date.now();
  const total = inputs.reduce((sum, i) => sum + ('bytes' in i ? i.bytes.length : i.size), 0);
  if (total > MAX_ARCHIVE_BYTES) throw new Error('This is more than 4 GB, too large for one archive.');

  const pending: Uint8Array[] = [];
  let failure: Error | null = null;
  let ended = false;
  let written = 0;
  let consumed = 0;
  const zip = new Zip((err, data, final) => {
    if (err) failure = err;
    else {
      pending.push(data);
      if (final) ended = true;
    }
  });
  const flush = async () => {
    if (failure) throw failure;
    while (pending.length) {
      const chunk = pending.shift()!;
      if (chunk.length) await sink.write(chunk);
      written += chunk.length;
    }
  };

  for (const input of inputs) {
    const entry = input.compress ? new ZipDeflate(input.name, { level: 6 }) : new ZipPassThrough(input.name);
    entry.mtime = mtime;
    zip.add(entry);
    if ('bytes' in input) {
      entry.push(input.bytes, true);
      consumed += input.bytes.length;
      await flush();
      options.onProgress?.(consumed, total);
      continue;
    }
    const source = input.open();
    try {
      if (source.size !== input.size) throw new Error(`${input.name} changed while it was being archived.`);
      if (source.size === 0) entry.push(new Uint8Array(0), true);
      let offset = 0;
      while (offset < source.size) {
        const chunk = await source.read(offset, Math.min(chunkSize, source.size - offset));
        if (!chunk.length) throw new Error(`${input.name} ended early while it was being archived.`);
        offset += chunk.length;
        entry.push(chunk, offset >= source.size);
        consumed += chunk.length;
        await flush();
        options.onProgress?.(consumed, total);
      }
    } finally {
      source.close();
    }
  }
  zip.end();
  await flush();
  if (!ended) throw new Error('The archive could not be finished.');
  if (written > 0xffffffff) throw new Error('This is more than 4 GB, too large for one archive.');
  return written;
}

export type ZipEntry = {
  name: string;
  /** 0 = stored, 8 = deflate. */
  method: number;
  crc: number;
  compressedSize: number;
  size: number;
  localHeaderOffset: number;
};

export class ZipFormatError extends Error {
  constructor(message = 'This file is not a valid backup archive, or it is incomplete.') {
    super(message);
    this.name = 'ZipFormatError';
  }
}

const u16 = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8);
const u32 = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

async function readExactly(source: ByteSource, offset: number, length: number): Promise<Uint8Array> {
  if (offset < 0 || offset + length > source.size) throw new ZipFormatError();
  const out = new Uint8Array(length);
  let got = 0;
  while (got < length) {
    const chunk = await source.read(offset + got, length - got);
    if (!chunk.length) throw new ZipFormatError();
    out.set(chunk, got);
    got += chunk.length;
  }
  return out;
}

/** Lists the archive's entries from its central directory. */
export async function readZipDirectory(source: ByteSource): Promise<Map<string, ZipEntry>> {
  if (source.size < 22) throw new ZipFormatError();
  const tailLength = Math.min(source.size, 22 + 0xffff);
  const tailStart = source.size - tailLength;
  const tail = await readExactly(source, tailStart, tailLength);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (u32(tail, i) === EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipFormatError();
  const count = u16(tail, eocd + 10);
  const cdSize = u32(tail, eocd + 12);
  const cdOffset = u32(tail, eocd + 16);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff)
    throw new ZipFormatError('This archive uses ZIP64, which Emerald backups never do.');
  if (cdOffset + cdSize > source.size || cdSize > 64 * 1024 * 1024) throw new ZipFormatError();
  const cd = await readExactly(source, cdOffset, cdSize);
  const entries = new Map<string, ZipEntry>();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > cd.length || u32(cd, p) !== CEN_SIG) throw new ZipFormatError();
    const flags = u16(cd, p + 8);
    const nameLength = u16(cd, p + 28);
    const extraLength = u16(cd, p + 30);
    const commentLength = u16(cd, p + 32);
    if (p + 46 + nameLength > cd.length) throw new ZipFormatError();
    const name = strFromU8(cd.subarray(p + 46, p + 46 + nameLength), !(flags & 0x800));
    const entry: ZipEntry = {
      name,
      method: u16(cd, p + 10),
      crc: u32(cd, p + 16),
      compressedSize: u32(cd, p + 20),
      size: u32(cd, p + 24),
      localHeaderOffset: u32(cd, p + 42),
    };
    if (flags & 1) throw new ZipFormatError('Encrypted archives are not supported.');
    if (entry.localHeaderOffset + 30 + entry.compressedSize > source.size) throw new ZipFormatError();
    if (!name.endsWith('/')) entries.set(name, entry);
    p += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

export type ExtractOptions = {
  chunkSize?: number;
  /** Called with the number of uncompressed bytes written so far. */
  onBytes?: (done: number) => void;
};

/**
 * Streams one entry into `sink`, verifying its size and CRC-32. Throws
 * (without closing the sink) on any mismatch.
 */
export async function extractZipEntry(source: ByteSource, entry: ZipEntry, sink: ByteSink, options: ExtractOptions = {}): Promise<void> {
  const chunkSize = options.chunkSize ?? DEFAULT_CHUNK;
  if (entry.method !== 0 && entry.method !== 8) throw new ZipFormatError(`${entry.name} uses an unsupported compression method.`);
  const header = await readExactly(source, entry.localHeaderOffset, 30);
  if (u32(header, 0) !== LOC_SIG) throw new ZipFormatError();
  const dataStart = entry.localHeaderOffset + 30 + u16(header, 26) + u16(header, 28);
  if (dataStart + entry.compressedSize > source.size) throw new ZipFormatError();

  const crc = new Crc32();
  let produced = 0;
  const pending: Uint8Array[] = [];
  const accept = (data: Uint8Array) => {
    produced += data.length;
    if (produced > entry.size) throw new ZipFormatError(`${entry.name} is larger than the archive says.`);
    crc.update(data);
    pending.push(data);
  };
  const inflater = entry.method === 8 ? new Inflate((data) => accept(data)) : null;
  const drain = async () => {
    while (pending.length) {
      const chunk = pending.shift()!;
      if (chunk.length) await sink.write(chunk);
    }
    options.onBytes?.(produced);
  };

  let read = 0;
  if (entry.compressedSize === 0) inflater?.push(new Uint8Array(0), true);
  while (read < entry.compressedSize) {
    const chunk = await readExactly(source, dataStart + read, Math.min(chunkSize, entry.compressedSize - read));
    read += chunk.length;
    if (inflater) inflater.push(chunk, read >= entry.compressedSize);
    else accept(chunk);
    await drain();
  }
  if (produced !== entry.size) throw new ZipFormatError(`${entry.name} is incomplete.`);
  if (crc.digest() !== entry.crc) throw new ZipFormatError(`${entry.name} is damaged (checksum mismatch).`);
}

/** Reads a small entry fully into memory. */
export async function readZipEntry(source: ByteSource, entry: ZipEntry, maxBytes = 16 * 1024 * 1024): Promise<Uint8Array> {
  if (entry.size > maxBytes) throw new ZipFormatError(`${entry.name} is unexpectedly large.`);
  const out = new Uint8Array(entry.size);
  let at = 0;
  await extractZipEntry(source, entry, {
    write: async (bytes) => {
      out.set(bytes, at);
      at += bytes.length;
    },
    close: () => undefined,
  });
  return out;
}

/** A ByteSource over bytes already in memory. */
export function memorySource(bytes: Uint8Array): ByteSource {
  return {
    size: bytes.length,
    read: async (offset, length) => bytes.subarray(offset, Math.min(bytes.length, offset + length)),
    close: () => undefined,
  };
}

/** A ByteSink that collects everything in memory (tests and small archives). */
export function memorySink(): ByteSink & { bytes(): Uint8Array } {
  const chunks: Uint8Array[] = [];
  return {
    write: async (b) => {
      chunks.push(b.slice());
    },
    close: () => undefined,
    bytes: () => {
      const total = chunks.reduce((s, c) => s + c.length, 0);
      const out = new Uint8Array(total);
      let at = 0;
      for (const c of chunks) {
        out.set(c, at);
        at += c.length;
      }
      return out;
    },
  };
}

/**
 * Compact binary encoding for stroke points stored in SQLite BLOBs.
 *
 * Layout (little endian):
 *   u8  version (1)
 *   u8  reserved
 *   u32 point count
 *   then per point: i16 x*8, i16 y*8, u8 pressure*255
 *
 * 5 bytes per point at 1/8 page-unit precision (about 0.03 mm on A4), roughly
 * a fifth of JSON. Coordinates are clamped to ±4095 page units.
 */
const VERSION = 1;
const HEADER = 6;
const STRIDE = 5;
const SCALE = 8;
const LIMIT = 4095;

function clampCoord(v: number): number {
  return Math.round(Math.max(-LIMIT, Math.min(LIMIT, v)) * SCALE);
}

export function encodePoints(points: readonly number[]): Uint8Array {
  const count = Math.floor(points.length / 3);
  const bytes = new Uint8Array(HEADER + count * STRIDE);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, VERSION);
  view.setUint32(2, count, true);
  for (let i = 0; i < count; i++) {
    const o = HEADER + i * STRIDE;
    view.setInt16(o, clampCoord(points[i * 3]!), true);
    view.setInt16(o + 2, clampCoord(points[i * 3 + 1]!), true);
    const p = points[i * 3 + 2]!;
    view.setUint8(o + 4, Math.round(Math.max(0, Math.min(1, p)) * 255));
  }
  return bytes;
}

export function decodePoints(bytes: Uint8Array): number[] {
  if (bytes.length < HEADER) return [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint8(0);
  if (version !== VERSION) throw new Error(`Unsupported stroke encoding v${version}`);
  const count = view.getUint32(2, true);
  const available = Math.floor((bytes.length - HEADER) / STRIDE);
  const n = Math.min(count, available);
  const out = new Array<number>(n * 3);
  for (let i = 0; i < n; i++) {
    const o = HEADER + i * STRIDE;
    out[i * 3] = view.getInt16(o, true) / SCALE;
    out[i * 3 + 1] = view.getInt16(o + 2, true) / SCALE;
    out[i * 3 + 2] = view.getUint8(o + 4) / 255;
  }
  return out;
}

/** Base64 helpers for embedding points in JSON (PDF annotations, backups). */
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? '=' : B64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? '=' : B64[c & 63];
  }
  return out;
}

export function base64ToBytes(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (B64.indexOf(clean[i]!) << 18) |
      (B64.indexOf(clean[i + 1] ?? 'A') << 12) |
      ((clean[i + 2] ? B64.indexOf(clean[i + 2]!) : 0) << 6) |
      (clean[i + 3] ? B64.indexOf(clean[i + 3]!) : 0);
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

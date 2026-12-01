const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

function randomChars(length: number): string {
  const cryptoObj = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } })
    .crypto;
  const bytes = new Uint8Array(length);
  if (cryptoObj?.getRandomValues) {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[bytes[i]! % ALPHABET.length];
  return out;
}

/**
 * Time-ordered unique id: 9 chars of base-36 milliseconds + 12 random chars.
 * Sorts roughly by creation time, which keeps SQLite b-tree inserts cheap.
 */
export function createId(now: number = Date.now()): string {
  return now.toString(36).padStart(9, '0') + randomChars(12);
}

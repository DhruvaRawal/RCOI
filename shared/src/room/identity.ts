// Random ids and seeds for rooms. Uses Web Crypto (globalThis.crypto), so the same room code runs
// in Node (the online server) and in a phone's WebView (hosting a Nearby game in the Android app).

const webCrypto = (globalThis as unknown as { crypto: { getRandomValues<T extends Uint8Array | Uint32Array>(a: T): T } }).crypto;

/** No I, O, 0 or 1 - easy to read aloud and type. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A cryptographically random integer in [0, n), without modulo bias. */
function randomInt(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  do webCrypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return buf[0] % n;
}

function randomHex(bytes: number): string {
  const buf = webCrypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomCode(length: number): string {
  let s = '';
  for (let i = 0; i < length; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return s;
}

/** Secret session token (lets a browser tab resume its seat). */
export function randomToken(): string {
  return randomHex(24);
}

/** Public player id. */
export function randomPlayerId(): string {
  return `u_${randomHex(6)}`;
}

/** 256-bit seed for the engine's ChaCha20 generator. */
export function randomSeed(): string {
  return randomHex(32);
}

export function shuffled<T>(arr: readonly T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

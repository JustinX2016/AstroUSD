// Zero-dependency encoding helpers: base64, SHA-256, bech32, Gno realm
// address derivation and `vm/qeval` result parsing.

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function utf8Encode(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export function utf8Decode(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + B64[(n >> 6) & 63]! + B64[n & 63]!;
  }
  const rem = bytes.length - i;
  if (rem === 1) {
    const n = bytes[i]! << 16;
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + "==";
  } else if (rem === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + B64[(n >> 6) & 63]! + "=";
  }
  return out;
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[\s=]/g, "");
  if (/[^A-Za-z0-9+/]/.test(clean)) throw new Error("invalid base64 input");
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const ch of clean) {
    acc = (acc << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

export const encodeBase64 = (text: string): string => bytesToBase64(utf8Encode(text));
export const decodeBase64 = (b64: string): string => utf8Decode(base64ToBytes(b64));

// ---------------- SHA-256 (FIPS 180-4) ----------------

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256(data: Uint8Array): Uint8Array {
  const bitLen = data.length * 8;
  const padLen = ((data.length + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(padLen);
  buf.set(data);
  buf[data.length] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000));
  dv.setUint32(padLen - 4, bitLen >>> 0);

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padLen; off += 64) {
    for (let t = 0; t < 16; t++) w[t] = dv.getUint32(off + t * 4);
    for (let t = 16; t < 64; t++) {
      const a = w[t - 15]!;
      const b = w[t - 2]!;
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
      const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
      w[t] = (w[t - 16]! + s0 + w[t - 7]! + s1) >>> 0;
    }
    let a = h[0]!, b = h[1]!, c = h[2]!, d = h[3]!, e = h[4]!, f = h[5]!, g = h[6]!, hh = h[7]!;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[t]! + w[t]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0]! + a) >>> 0; h[1] = (h[1]! + b) >>> 0; h[2] = (h[2]! + c) >>> 0; h[3] = (h[3]! + d) >>> 0;
    h[4] = (h[4]! + e) >>> 0; h[5] = (h[5]! + f) >>> 0; h[6] = (h[6]! + g) >>> 0; h[7] = (h[7]! + hh) >>> 0;
  }
  const out = new Uint8Array(32);
  const odv = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) odv.setUint32(i * 4, h[i]!);
  return out;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------- bech32 (BIP-173) ----------------

const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const BECH32_GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function bech32Polymod(values: number[]): number {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= BECH32_GEN[i]!;
  }
  return chk >>> 0;
}

function hrpExpand(hrp: string): number[] {
  const out: number[] = [];
  for (const c of hrp) out.push(c.charCodeAt(0) >> 5);
  out.push(0);
  for (const c of hrp) out.push(c.charCodeAt(0) & 31);
  return out;
}

function convertBits(data: ArrayLike<number>, from: number, to: number, pad: boolean): number[] {
  let acc = 0;
  let bits = 0;
  const out: number[] = [];
  const maxv = (1 << to) - 1;
  for (let i = 0; i < data.length; i++) {
    const v = data[i]!;
    if (v < 0 || v >> from !== 0) throw new Error("convertBits: invalid value");
    acc = (acc << from) | v;
    bits += from;
    while (bits >= to) {
      bits -= to;
      out.push((acc >> bits) & maxv);
    }
  }
  if (pad) {
    if (bits > 0) out.push((acc << (to - bits)) & maxv);
  } else if (bits >= from || ((acc << (to - bits)) & maxv) !== 0) {
    throw new Error("convertBits: invalid padding");
  }
  return out;
}

export function bech32Encode(hrp: string, data: Uint8Array): string {
  const words = convertBits(data, 8, 5, true);
  const pm = bech32Polymod([...hrpExpand(hrp), ...words, 0, 0, 0, 0, 0, 0]) ^ 1;
  const checksum: number[] = [];
  for (let i = 0; i < 6; i++) checksum.push((pm >>> (5 * (5 - i))) & 31);
  return hrp + "1" + [...words, ...checksum].map((x) => BECH32_CHARSET[x]).join("");
}

export function bech32Decode(addr: string): { hrp: string; data: Uint8Array } {
  if (addr !== addr.toLowerCase() && addr !== addr.toUpperCase()) throw new Error("bech32: mixed case");
  const s = addr.toLowerCase();
  const pos = s.lastIndexOf("1");
  if (pos < 1 || pos + 7 > s.length || s.length > 90) throw new Error("bech32: invalid separator position");
  const hrp = s.slice(0, pos);
  const words: number[] = [];
  for (const c of s.slice(pos + 1)) {
    const v = BECH32_CHARSET.indexOf(c);
    if (v < 0) throw new Error("bech32: invalid character");
    words.push(v);
  }
  if (bech32Polymod([...hrpExpand(hrp), ...words]) !== 1) throw new Error("bech32: invalid checksum");
  return { hrp, data: Uint8Array.from(convertBits(words.slice(0, -6), 5, 8, false)) };
}

/** True when `addr` is a valid 20-byte Gno bech32 address (`g1...`). */
export function isGnoAddress(addr: string): boolean {
  try {
    const { hrp, data } = bech32Decode(addr.trim());
    return hrp === "g" && data.length === 20;
  } catch {
    return false;
  }
}

/**
 * Derives the on-chain address of a realm exactly like Gno's
 * `gnolang.DerivePkgCryptoAddr(pkgPath)`: bech32("g", sha256("pkgPath:" + path)[:20]).
 * This is the spender address users must `Approve` for GRC-20 pulls.
 */
export function derivePkgAddress(pkgPath: string): string {
  const digest = sha256(utf8Encode("pkgPath:" + pkgPath));
  return bech32Encode("g", digest.subarray(0, 20));
}

// ---------------- vm/qeval result parsing ----------------

export interface QevalValue {
  /** Raw value literal as printed by GnoVM (strings still Go-quoted). */
  raw: string;
  /** Gno type name, e.g. `uint64`, `string`, `bool`, `error`. */
  type: string;
}

/**
 * Parses GnoVM `vm/qeval` output. Each return value is printed on its own line
 * as `(<value> <type>)`, e.g. `(123 uint64)`, `("ok" string)`, `(nil error)`.
 */
export function parseQevalValues(raw: string): QevalValue[] {
  const out: QevalValue[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    const m = /^\(([\s\S]*)\s(\S+)\)$/.exec(t);
    if (m) {
      out.push({ raw: m[1]!.trim(), type: m[2]! });
    } else if (t === "(nil)" || t === "nil") {
      out.push({ raw: "nil", type: "nil" });
    } else if (t === "(undefined)" || t === "undefined") {
      out.push({ raw: "undefined", type: "undefined" });
    } else {
      out.push({ raw: t, type: "" });
    }
  }
  return out;
}

/** Decodes a Go `%q` quoted string literal (superset of JSON string escapes). */
export function unquoteGoString(lit: string): string {
  const s = lit.trim();
  if (s.length >= 2 && s.startsWith("`") && s.endsWith("`")) return s.slice(1, -1);
  if (s.length < 2 || !s.startsWith('"') || !s.endsWith('"')) {
    throw new Error(`not a quoted Go string: ${s.slice(0, 32)}`);
  }
  const body = s.slice(1, -1);
  const bytes: number[] = [];
  const pushStr = (str: string) => bytes.push(...utf8Encode(str));
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (c !== "\\") {
      pushStr(c);
      continue;
    }
    const n = body[++i];
    switch (n) {
      case "n": bytes.push(10); break;
      case "t": bytes.push(9); break;
      case "r": bytes.push(13); break;
      case "a": bytes.push(7); break;
      case "b": bytes.push(8); break;
      case "f": bytes.push(12); break;
      case "v": bytes.push(11); break;
      case "\\": bytes.push(92); break;
      case '"': bytes.push(34); break;
      case "'": bytes.push(39); break;
      case "x": {
        bytes.push(parseInt(body.slice(i + 1, i + 3), 16));
        i += 2;
        break;
      }
      case "u": {
        pushStr(String.fromCodePoint(parseInt(body.slice(i + 1, i + 5), 16)));
        i += 4;
        break;
      }
      case "U": {
        pushStr(String.fromCodePoint(parseInt(body.slice(i + 1, i + 9), 16)));
        i += 8;
        break;
      }
      default: {
        if (n !== undefined && /[0-7]/.test(n)) {
          bytes.push(parseInt(body.slice(i, i + 3), 8));
          i += 2;
        } else {
          throw new Error(`invalid escape \\${n ?? ""}`);
        }
      }
    }
  }
  return utf8Decode(Uint8Array.from(bytes));
}

/** Extracts a string return value from raw qeval output (or passes through bare text). */
export function qevalString(raw: string): string {
  const vals = parseQevalValues(raw);
  const first = vals[0];
  if (!first) return "";
  if (first.raw.startsWith('"') || first.raw.startsWith("`")) return unquoteGoString(first.raw);
  return first.raw;
}

/** Extracts an integer return value (`(123 uint64)` / `(-5 int64)`) as bigint. */
export function qevalBigInt(raw: string, index = 0): bigint {
  const v = parseQevalValues(raw)[index];
  if (!v || !/^-?\d+$/.test(v.raw)) throw new Error(`qeval: expected integer, got ${raw.slice(0, 64)}`);
  return BigInt(v.raw);
}

/** Extracts a boolean return value. */
export function qevalBool(raw: string, index = 0): boolean {
  const v = parseQevalValues(raw)[index];
  if (!v || (v.raw !== "true" && v.raw !== "false")) throw new Error(`qeval: expected bool, got ${raw.slice(0, 64)}`);
  return v.raw === "true";
}

/**
 * Interprets an `error` return value: `(nil error)` / `(undefined)` → null, otherwise the
 * best-effort error message (quoted strings are unquoted).
 */
export function qevalError(raw: string): string | null {
  const v = parseQevalValues(raw)[0];
  if (!v) return null;
  if (v.raw === "nil" || v.raw === "" || v.raw === "undefined" || v.raw === "(undefined)" || v.raw === "(nil)") {
    return null;
  }
  const quoted = /"((?:[^"\\]|\\.)*)"/.exec(v.raw);
  if (quoted) {
    try {
      return unquoteGoString(`"${quoted[1]}"`);
    } catch {
      return quoted[1]!;
    }
  }
  return v.raw;
}

/**
 * JSON.parse that keeps integers with more than 15 digits exact by quoting
 * them before parsing (uint64 values above 2^53 would otherwise lose precision).
 */
export function parseJSONLossless<T = unknown>(text: string): T {
  // Only rewrite numeric literals that appear as values (after ':' or '[' or ',').
  const safe = text.replace(/([:\[,]\s*)(-?\d{16,})(?=\s*[,\]}])/g, '$1"$2"');
  return JSON.parse(safe) as T;
}

/** Coerces a JSON number / numeric string / bigint into bigint (defaults to 0n). */
export function toBig(v: unknown): bigint {
  if (typeof v === "bigint") return v;
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return 0n;
    return BigInt(Math.trunc(v));
  }
  if (typeof v === "string" && /^-?\d+$/.test(v.trim())) return BigInt(v.trim());
  return 0n;
}

export function toNum(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
  return 0;
}

export function toBool(v: unknown): boolean {
  return v === true || v === "true" || v === 1;
}

export function toStr(v: unknown): string {
  if (typeof v === "string") return v;
  if (v === null || v === undefined) return "";
  return String(v);
}

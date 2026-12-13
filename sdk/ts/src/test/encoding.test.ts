import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  base64ToBytes,
  bech32Decode,
  bech32Encode,
  bytesToBase64,
  decodeBase64,
  derivePkgAddress,
  encodeBase64,
  isGnoAddress,
  parseJSONLossless,
  parseQevalValues,
  qevalBigInt,
  qevalBool,
  qevalError,
  qevalString,
  sha256,
  toHex,
  unquoteGoString,
  utf8Encode,
} from "../encoding.js";

test("base64 round-trips arbitrary UTF-8 and matches Buffer", () => {
  for (const s of ["", "a", "ab", "abc", "gno.land/r/ausd/cdp_engine.ExportBranchesJSON()", "aUSD ✓ ₫ 漢字"]) {
    const b64 = encodeBase64(s);
    assert.equal(b64, Buffer.from(s, "utf8").toString("base64"));
    assert.equal(decodeBase64(b64), s);
  }
  const bytes = Uint8Array.from({ length: 257 }, (_, i) => i & 0xff);
  assert.deepEqual(base64ToBytes(bytesToBase64(bytes)), bytes);
  assert.throws(() => base64ToBytes("@@@"));
});

test("sha256 matches node:crypto across padding boundaries", () => {
  for (const len of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000]) {
    const data = Uint8Array.from({ length: len }, (_, i) => (i * 31 + 7) & 0xff);
    assert.equal(toHex(sha256(data)), createHash("sha256").update(data).digest("hex"), `len=${len}`);
  }
  assert.equal(
    toHex(sha256(utf8Encode("abc"))),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
  );
});

test("bech32 encode/decode round trip + checksum guard", () => {
  const data = Uint8Array.from({ length: 20 }, (_, i) => i * 13);
  const addr = bech32Encode("g", data);
  const dec = bech32Decode(addr);
  assert.equal(dec.hrp, "g");
  assert.deepEqual(dec.data, data);
  const corrupted = addr.slice(0, -1) + (addr.endsWith("q") ? "p" : "q");
  assert.throws(() => bech32Decode(corrupted));
});

test("derivePkgAddress matches Gno DerivePkgAddr test vector", () => {
  // gno.land/pkg/integration/testdata/grc20_registry_emit.txtar
  assert.equal(derivePkgAddress("gno.land/r/grc20transfer"), "g13dkxh9kxdamjrjcq80hn97frs3lweagvv0uf77");
  assert.ok(isGnoAddress(derivePkgAddress("gno.land/r/g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x/ausd/cdp_engine")));
});

test("isGnoAddress validates hrp, length and checksum", () => {
  assert.ok(isGnoAddress("g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x"));
  assert.ok(!isGnoAddress("g1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68y"));
  assert.ok(!isGnoAddress("cosmos1fh3ywykhh6lsfe8w35wd2jewux7v9sf2jec68x"));
  assert.ok(!isGnoAddress(""));
  assert.ok(!isGnoAddress("not an address"));
});

test("qeval parser handles primitive, multi-return, string and error outputs", () => {
  assert.equal(qevalBigInt("(123456789012345678 uint64)\n"), 123456789012345678n);
  assert.equal(qevalBigInt("(-5 int64)"), -5n);
  assert.equal(qevalBool("(true bool)"), true);
  const multi = '(false bool)\n("undercollateralized_circuit_breaker" string)\n';
  const vals = parseQevalValues(multi);
  assert.equal(vals.length, 2);
  assert.equal(vals[0]!.type, "bool");
  assert.equal(unquoteGoString(vals[1]!.raw), "undercollateralized_circuit_breaker");
  assert.equal(qevalString('("{\\"a\\":1,\\"b\\":\\"x (y) z\\"}" string)'), '{"a":1,"b":"x (y) z"}');
  assert.equal(qevalError("(nil error)"), null);
  assert.equal(qevalError("(nil)"), null);
  // Gno 0.9 onyx-1 vm/qeval prints nil error interface values as "(undefined)"
  assert.deepEqual(parseQevalValues("(undefined)\n"), [{ raw: "undefined", type: "undefined" }]);
  assert.equal(qevalError("(undefined)"), null);
  assert.equal(qevalError("(undefined)\n"), null);
  assert.equal(qevalError("undefined"), null);
  assert.equal(qevalError("(undefined error)"), null);
  assert.equal(qevalError('(&errors.errorString{s:"invariant 1 violated"} *errors.errorString)'), "invariant 1 violated");
  assert.throws(() => qevalBigInt('("x" string)'));
});

test("unquoteGoString decodes Go escapes", () => {
  assert.equal(unquoteGoString('"a\\tb\\n\\x41\\u00e9\\U0001F600\\101"'), "a\tb\nAé😀A");
  assert.equal(unquoteGoString("`raw \\n`"), "raw \\n");
  assert.throws(() => unquoteGoString("abc"));
});

test("parseJSONLossless keeps uint64 precision", () => {
  const o = parseJSONLossless<{ a: string; b: number; c: string[] }>(
    '{"a":18446744073709551615,"b":42,"c":[12345678901234567890,1]}'
  );
  assert.equal(o.a, "18446744073709551615");
  assert.equal(o.b, 42);
  assert.equal(o.c[0], "12345678901234567890");
});

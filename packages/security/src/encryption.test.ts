import { describe, expect, it } from "vitest";
import {
  decrypt,
  DecryptionError,
  encrypt,
  generateKeyEntry,
  KeyringError,
  needsReEncryption,
  parseKeyring,
} from "./encryption";
import { randomToken, safeEqual, sha256 } from "./tokens";

const k1 = generateKeyEntry("v1");
const k2 = generateKeyEntry("v2");

describe("token encryption", () => {
  it("round-trips and uses a fresh IV each time", () => {
    const ring = parseKeyring(k1);
    const a = encrypt("ya29.secret-access-token", ring);
    const b = encrypt("ya29.secret-access-token", ring);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ct).not.toContain("secret");
    expect(decrypt(a, ring)).toBe("ya29.secret-access-token");
  });

  it("detects tampering", () => {
    const ring = parseKeyring(k1);
    const value = encrypt("refresh-token", ring);
    const flipped = Buffer.from(value.ct, "base64");
    flipped.writeUInt8(flipped.readUInt8(0) ^ 1, 0);
    expect(() => decrypt({ ...value, ct: flipped.toString("base64") }, ring)).toThrow(
      DecryptionError,
    );
  });

  it("rejects a different key under the same version", () => {
    const value = encrypt("x", parseKeyring(k1));
    expect(() => decrypt(value, parseKeyring(generateKeyEntry("v1")))).toThrow(DecryptionError);
  });

  it("supports rotation: new key encrypts, old key still decrypts", () => {
    const old = encrypt("x", parseKeyring(k1));
    const rotated = parseKeyring(`${k2},${k1}`);
    expect(decrypt(old, rotated)).toBe("x");
    expect(needsReEncryption(old, rotated)).toBe(true);
    expect(encrypt("y", rotated).v).toBe("v2");
  });

  it("validates the keyring without echoing key material", () => {
    expect(() => parseKeyring(undefined)).toThrow(KeyringError);
    expect(() => parseKeyring("v1:dG9vLXNob3J0")).toThrow(/32 bytes/);
    try {
      parseKeyring("v1:dG9vLXNob3J0");
    } catch (e) {
      expect(String(e)).not.toContain("dG9vLXNob3J0");
    }
    expect(() => parseKeyring(`${k1},${k1}`)).toThrow(/Duplicate/);
  });
});

describe("token helpers", () => {
  it("generates 256-bit url-safe tokens", () => {
    const t = randomToken();
    expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(t);
  });

  it("hashes and compares", () => {
    expect(sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
});

describe("canonical content hashing", async () => {
  const { canonicalJson, contentHash } = await import("./canonical");
  it("ignores key order and undefined members at every level", () => {
    const a = { title: "Lab", due: { date: "2026-12-04", time: null }, extra: undefined };
    const b = { due: { time: null, date: "2026-12-04" }, title: "Lab" };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(contentHash(a)).toBe(contentHash(b));
  });
  it("changes when content changes, including array order", () => {
    expect(contentHash({ t: "a" })).not.toBe(contentHash({ t: "b" }));
    expect(contentHash({ m: [1, 2] })).not.toBe(contentHash({ m: [2, 1] }));
  });
});

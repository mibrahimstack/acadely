import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM encryption for secrets at rest (OAuth tokens, PKCE verifiers).
 *
 * Keyring format (env TOKEN_ENCRYPTION_KEYS): "v2:<base64 32 bytes>,v1:<base64 32 bytes>".
 * The FIRST key encrypts; any listed key can decrypt. Rotate by prepending a new key,
 * re-encrypting stored values, then removing the old key.
 */

const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const IV_BYTES = 12; // 96-bit IV, the GCM recommendation

export interface EncryptedValue {
  v: string; // key version
  iv: string; // base64
  tag: string; // base64 auth tag
  ct: string; // base64 ciphertext
}

export interface Keyring {
  current: { version: string; key: Buffer };
  keys: Map<string, Buffer>;
}

export class KeyringError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KeyringError";
  }
}

export class DecryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DecryptionError";
  }
}

/** Parses the keyring env value. Error messages never include key material. */
export function parseKeyring(spec: string | undefined): Keyring {
  if (!spec?.trim()) throw new KeyringError("TOKEN_ENCRYPTION_KEYS is not set");
  const keys = new Map<string, Buffer>();
  let current: Keyring["current"] | undefined;
  for (const entry of spec
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)) {
    const sep = entry.indexOf(":");
    if (sep <= 0) throw new KeyringError("Each key must look like <version>:<base64 key>");
    const version = entry.slice(0, sep);
    const key = Buffer.from(entry.slice(sep + 1), "base64");
    if (key.length !== KEY_BYTES) {
      throw new KeyringError(`Key "${version}" must be ${KEY_BYTES} bytes (base64-encoded)`);
    }
    if (keys.has(version)) throw new KeyringError(`Duplicate key version "${version}"`);
    keys.set(version, key);
    current ??= { version, key };
  }
  if (!current) throw new KeyringError("TOKEN_ENCRYPTION_KEYS has no keys");
  return { current, keys };
}

export function encrypt(plaintext: string, keyring: Keyring): EncryptedValue {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, keyring.current.key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    v: keyring.current.version,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ct: ct.toString("base64"),
  };
}

export function decrypt(value: EncryptedValue, keyring: Keyring): string {
  const key = keyring.keys.get(value.v);
  if (!key) throw new DecryptionError(`No key for version "${value.v}"`);
  try {
    const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(value.iv, "base64"));
    decipher.setAuthTag(Buffer.from(value.tag, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(value.ct, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    // Wrong key or tampered ciphertext; never echo the value.
    throw new DecryptionError("Decryption failed (wrong key or tampered value)");
  }
}

/** True when the value was encrypted with an older key and should be re-encrypted. */
export function needsReEncryption(value: EncryptedValue, keyring: Keyring): boolean {
  return value.v !== keyring.current.version;
}

/** Generates a keyring entry for `.env`. */
export function generateKeyEntry(version: string): string {
  return `${version}:${randomBytes(KEY_BYTES).toString("base64")}`;
}

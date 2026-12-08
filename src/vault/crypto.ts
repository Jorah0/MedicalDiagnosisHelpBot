/**
 * Standard browser cryptography (Web Crypto API): PBKDF2-SHA-256 turns the passphrase into an AES-256-GCM key.
 * GCM authenticates as well as encrypts, so a wrong key or any tampering makes decryption fail.
 */

/** OWASP's recommended minimum for PBKDF2-HMAC-SHA256. */
export const KDF_ITERATIONS = 600_000;

export interface Sealed {
  /** 96-bit random nonce, unique per encryption. */
  iv: Uint8Array<ArrayBuffer>;
  /** Ciphertext with the GCM authentication tag appended. */
  data: ArrayBuffer;
  /** Encrypted with its storage slot as additional data (absent on records saved before that existed). */
  bound?: true;
}

export const randomSalt = () => crypto.getRandomValues(new Uint8Array(16));

/** Derives a non-extractable AES-256-GCM key: scripts can use it but can never read it out. */
export async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations = KDF_ITERATIONS): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
}

/** Encryption key plus a separate HMAC key that turns ids into opaque storage tags. */
export interface VaultKeys {
  enc: CryptoKey;
  tag: CryptoKey;
}

const TAG_SALT_SUFFIX = new TextEncoder().encode("|medidx-tag");

/**
 * Both vault keys from one passphrase. The tag key uses a distinct salt, so it is independent of the
 * encryption key; both are non-extractable.
 */
export async function deriveKeys(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations = KDF_ITERATIONS): Promise<VaultKeys> {
  const tagSalt = new Uint8Array(salt.length + TAG_SALT_SUFFIX.length);
  tagSalt.set(salt);
  tagSalt.set(TAG_SALT_SUFFIX, salt.length);
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  const [enc, tag] = await Promise.all([
    deriveKey(passphrase, salt, iterations),
    crypto.subtle.deriveKey({ name: "PBKDF2", salt: tagSalt, iterations, hash: "SHA-256" }, base, { name: "HMAC", hash: "SHA-256", length: 256 }, false, [
      "sign",
    ]),
  ]);
  return { enc, tag };
}

/** Opaque, stable storage tag for an id: HMAC-SHA-256, hex. Unlinkable to the id without the passphrase. */
export async function tagOf(keys: VaultKeys, id: string): Promise<string> {
  const mac = await crypto.subtle.sign("HMAC", keys.tag, new TextEncoder().encode(id));
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Encrypts. With a `slot` (e.g. the record's storage name), the ciphertext is bound to it as GCM additional data:
 * moved anywhere else, it fails to decrypt instead of passing as another record.
 */
export async function seal(key: CryptoKey, plain: BufferSource, slot?: string): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = slot === undefined ? undefined : new TextEncoder().encode(slot);
  const data = await crypto.subtle.encrypt(additionalData ? { name: "AES-GCM", iv, additionalData } : { name: "AES-GCM", iv }, key, plain);
  return additionalData ? { iv, data, bound: true } : { iv, data };
}

/** Throws if the key is wrong, the data was altered, or a slot-bound record is opened from another slot. */
export function open(key: CryptoKey, sealed: Sealed, slot?: string): Promise<ArrayBuffer> {
  if (!sealed.bound) return crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.iv }, key, sealed.data); // saved before slot binding
  if (slot === undefined) return Promise.reject(new Error("This record is bound to a slot."));
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.iv, additionalData: new TextEncoder().encode(slot) }, key, sealed.data);
}

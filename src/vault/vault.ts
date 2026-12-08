import { KDF_ITERATIONS, deriveKeys, open, randomSalt, seal, tagOf, type Sealed, type VaultKeys } from "./crypto";

/**
 * Encrypted store in this browser's IndexedDB for medical files and per-person wellbeing records.
 * Contents, file names, types and dates are encrypted (AES-256-GCM). Records are filed under an HMAC tag of
 * the person's id, so without the passphrase nobody can tell whose data is whose, or who has any.
 */

const DB_NAME = "medidx-vault";
const META = "meta";
const FILES = "files";
/** Encrypted JSON documents, keyed by "wellbeing:<tag>". */
const DOCS = "docs";
const DB_VERSION = 3;
const VERIFIER = new TextEncoder().encode("medidx-vault-v1");

export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export class WrongPassphraseError extends Error {
  constructor() {
    super("Wrong passphrase.");
  }
}
export class FileTooLargeError extends Error {
  constructor(name: string) {
    super(`${name} is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  }
}

const OTHER_TABS = "Close other MediDx tabs, then reload this one, to finish opening encrypted storage.";

interface VaultConfig {
  salt: Uint8Array<ArrayBuffer>;
  iterations: number;
  /** A known value encrypted with the key; decrypting it proves the passphrase is right. */
  verifier: Sealed;
}
interface FileRecord {
  id: string;
  /** HMAC tag of the owner's patient id. */
  owner: string;
  meta: Sealed;
  body: Sealed;
}
export interface StoredFile {
  id: string;
  name: string;
  type: string;
  size: number;
  addedAt: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    // Creates whatever is missing, so older vaults upgrade in place without losing data.
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(META)) d.createObjectStore(META);
      if (!d.objectStoreNames.contains(DOCS)) d.createObjectStore(DOCS);
      const files = d.objectStoreNames.contains(FILES) ? req.transaction!.objectStore(FILES) : d.createObjectStore(FILES, { keyPath: "id" });
      if (!files.indexNames.contains("owner")) files.createIndex("owner", "owner");
      // v1/v2 indexed the patient id in the clear; drop it (such records surface as orphans after unlock).
      if (files.indexNames.contains("patientId")) files.deleteIndex("patientId");
    };
    req.onblocked = () => reject(new Error(OTHER_TABS));
    req.onsuccess = () => {
      const d = req.result;
      // Another tab is upgrading or deleting the vault: step aside instead of blocking it.
      d.onversionchange = () => {
        d.close();
        dbPromise = null;
      };
      resolve(d);
    };
    req.onerror = () => reject(req.error);
  }).catch((e) => {
    dbPromise = null; // allow a retry
    throw e;
  });
  return dbPromise;
}

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("Vault transaction aborted"));
  });

/** Runs one request in its own transaction and waits for the transaction to commit. */
async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = (await db()).transaction(store, mode);
  const req = fn(tx.objectStore(store));
  await done(tx);
  return req.result;
}

export async function vaultExists(): Promise<boolean> {
  return (await run(META, "readonly", (s) => s.get("config"))) !== undefined;
}

/** Creates the vault and returns its keys. The passphrase itself is never stored. */
export async function createVault(passphrase: string, iterations = KDF_ITERATIONS): Promise<VaultKeys> {
  const salt = randomSalt();
  const keys = await deriveKeys(passphrase, salt, iterations);
  const config: VaultConfig = { salt, iterations, verifier: await seal(keys.enc, VERIFIER) };
  try {
    // `add` fails if a config exists, so two tabs can't overwrite each other's vault.
    await run(META, "readwrite", (s) => s.add(config, "config"));
  } catch {
    throw new Error("A vault already exists in this browser.");
  }
  return keys;
}

export async function unlockVault(passphrase: string): Promise<VaultKeys> {
  const config = (await run(META, "readonly", (s) => s.get("config"))) as VaultConfig | undefined;
  if (!config) throw new Error("No vault in this browser.");
  const keys = await deriveKeys(passphrase, config.salt, config.iterations);
  try {
    await open(keys.enc, config.verifier);
  } catch {
    throw new WrongPassphraseError();
  }
  return keys;
}

// Files ----------------------------------------------------------------------------

/** Formats a browser shows without running script. Anything else is only ever downloaded. */
const INLINE_TYPES = new Set(["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "text/plain"]);
export const canOpenInline = (type: string) => INLINE_TYPES.has(type.split(";")[0].trim().toLowerCase());

export async function addFile(keys: VaultKeys, patientId: string, file: { name: string; type: string; bytes: Uint8Array<ArrayBuffer> }): Promise<string> {
  if (file.bytes.byteLength > MAX_FILE_BYTES) throw new FileTooLargeError(file.name);
  const meta = { name: file.name, type: file.type || "application/octet-stream", size: file.bytes.byteLength, addedAt: Date.now() };
  const id = crypto.randomUUID();
  const owner = await tagOf(keys, patientId);
  const record: FileRecord = {
    id,
    owner,
    meta: await seal(keys.enc, new TextEncoder().encode(JSON.stringify(meta)), fileSlot("meta", id, owner)),
    body: await seal(keys.enc, file.bytes, fileSlot("body", id, owner)),
  };
  await run(FILES, "readwrite", (s) => s.put(record));
  return record.id;
}

/** Each part of a file is bound to its id and owner, so it can't be swapped onto another file or person. */
const fileSlot = (part: "meta" | "body", id: string, owner: string) => `file-${part}:${id}:${owner}`;

/** This patient's files, newest first. */
export async function listFiles(keys: VaultKeys, patientId: string): Promise<StoredFile[]> {
  const owner = await tagOf(keys, patientId);
  const records = (await run(FILES, "readonly", (s) => s.index("owner").getAll(owner))) as FileRecord[];
  const files = await Promise.all(
    records.map(async (r) => ({
      id: r.id,
      ...(JSON.parse(new TextDecoder().decode(await open(keys.enc, r.meta, fileSlot("meta", r.id, r.owner)))) as Omit<StoredFile, "id">),
    })),
  );
  return files.sort((a, b) => b.addedAt - a.addedAt);
}

/** Decrypts one file into a Blob (in memory only). */
export async function readFile(keys: VaultKeys, id: string): Promise<Blob> {
  const r = (await run(FILES, "readonly", (s) => s.get(id))) as FileRecord | undefined;
  if (!r) throw new Error("File not found.");
  const meta = JSON.parse(new TextDecoder().decode(await open(keys.enc, r.meta, fileSlot("meta", r.id, r.owner)))) as StoredFile;
  return new Blob([await open(keys.enc, r.body, fileSlot("body", r.id, r.owner))], { type: meta.type });
}

export async function deleteFile(id: string): Promise<void> {
  await run(FILES, "readwrite", (s) => s.delete(id));
}

// Wellbeing records --------------------------------------------------------------------

const wellbeingName = async (keys: VaultKeys, patientId: string) => `wellbeing:${await tagOf(keys, patientId)}`;

export async function saveWellbeing(keys: VaultKeys, patientId: string, value: unknown): Promise<void> {
  const name = await wellbeingName(keys, patientId);
  const sealed = await seal(keys.enc, new TextEncoder().encode(JSON.stringify(value)), name);
  await run(DOCS, "readwrite", (s) => s.put(sealed, name));
}

/** The decrypted record, or undefined if none is stored. */
export async function loadWellbeing<T = unknown>(keys: VaultKeys, patientId: string): Promise<T | undefined> {
  const name = await wellbeingName(keys, patientId);
  const sealed = (await run(DOCS, "readonly", (s) => s.get(name))) as Sealed | undefined;
  return sealed ? (JSON.parse(new TextDecoder().decode(await open(keys.enc, sealed, name))) as T) : undefined;
}

// Housekeeping -------------------------------------------------------------------------

/** Removes a person's files and wellbeing record in one transaction: all or nothing. */
export async function deletePatientData(keys: VaultKeys, patientId: string): Promise<void> {
  const owner = await tagOf(keys, patientId);
  const name = await wellbeingName(keys, patientId);
  const tx = (await db()).transaction([FILES, DOCS], "readwrite");
  const files = tx.objectStore(FILES);
  const ids = files.index("owner").getAllKeys(owner);
  ids.onsuccess = () => ids.result.forEach((id) => files.delete(id));
  tx.objectStore(DOCS).delete(name);
  await done(tx);
}

export interface Orphans {
  files: string[];
  docs: string[];
}

/** Stored items that belong to none of these people (deleted while locked, dropped by an import, older formats). */
export async function findOrphans(keys: VaultKeys, patientIds: string[]): Promise<Orphans> {
  const owners = new Set(await Promise.all(patientIds.map((id) => tagOf(keys, id))));
  const docNames = new Set([...owners].map((t) => `wellbeing:${t}`));
  const records = (await run(FILES, "readonly", (s) => s.getAll())) as Partial<FileRecord>[];
  const docKeys = (await run(DOCS, "readonly", (s) => s.getAllKeys())) as string[];
  return {
    files: records.filter((r) => !r.owner || !owners.has(r.owner)).map((r) => r.id!),
    docs: docKeys.filter((k) => !docNames.has(k)),
  };
}

export async function deleteOrphans(o: Orphans): Promise<void> {
  const tx = (await db()).transaction([FILES, DOCS], "readwrite");
  o.files.forEach((id) => tx.objectStore(FILES).delete(id));
  o.docs.forEach((k) => tx.objectStore(DOCS).delete(k));
  await done(tx);
}

/** Deletes the whole vault, files included. The only way out of a forgotten passphrase. */
export async function resetVault(): Promise<void> {
  if (dbPromise) (await dbPromise.catch(() => null))?.close();
  dbPromise = null;
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("Close other MediDx tabs, then try again."));
  });
}

// Backup ---------------------------------------------------------------------------------

export class DifferentVaultError extends Error {
  constructor() {
    super("This backup belongs to a different vault than the one in this browser. Restore it in a browser without a vault, or reset this vault first.");
  }
}
const INVALID_BACKUP = "This is not a valid MediDx vault backup.";

interface SealedB64 {
  iv: string;
  data: string;
  bound?: true;
}

/** Restore refuses settings that would weaken unlocking or make it freeze the tab. */
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 10_000_000;
const SALT_BYTES = 16;
const MAX_BACKUP_FILES = 10_000;
const MAX_BACKUP_DOCS = 10_000;
/** Base64 of the largest allowed file plus its GCM tag. */
const MAX_B64_CHARS = Math.ceil(((MAX_FILE_BYTES + 16) * 4) / 3) + 4;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The vault exactly as stored: ciphertext, opaque tags, and the salt/settings needed to unlock it with the passphrase. */
export interface VaultBackup {
  kind: "medidx-vault";
  version: 1;
  config: { salt: string; iterations: number; verifier: SealedB64 };
  files: { id: string; owner: string; meta: SealedB64; body: SealedB64 }[];
  docs: [string, SealedB64][];
}

function toB64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(s: unknown): Uint8Array<ArrayBuffer> {
  if (typeof s !== "string" || s.length > MAX_B64_CHARS) throw new Error(INVALID_BACKUP);
  try {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  } catch {
    throw new Error(INVALID_BACKUP);
  }
}
const sealedToB64 = (x: Sealed): SealedB64 => ({ iv: toB64(x.iv), data: toB64(new Uint8Array(x.data)), ...(x.bound ? { bound: true } : {}) });
function sealedFromB64(x: unknown): Sealed {
  const o = x as Partial<SealedB64> | null;
  const iv = fromB64(o?.iv);
  if (iv.length !== 12) throw new Error(INVALID_BACKUP);
  const data = fromB64(o?.data).buffer;
  return o?.bound === true ? { iv, data, bound: true } : { iv, data };
}
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Everything in the vault, still encrypted, or null when this browser has no vault. Needs no passphrase.
 * Read in one transaction, with each document's name and value taken together, so the snapshot is consistent.
 */
export async function exportVault(): Promise<VaultBackup | null> {
  const tx = (await db()).transaction([META, FILES, DOCS], "readonly");
  const configReq = tx.objectStore(META).get("config");
  const filesReq = tx.objectStore(FILES).getAll();
  const docs: [string, Sealed][] = [];
  const cursorReq = tx.objectStore(DOCS).openCursor();
  cursorReq.onsuccess = () => {
    const c = cursorReq.result;
    if (!c) return;
    docs.push([c.key as string, c.value as Sealed]);
    c.continue();
  };
  await done(tx);
  const config = configReq.result as VaultConfig | undefined;
  if (!config) return null;
  return {
    kind: "medidx-vault",
    version: 1,
    config: { salt: toB64(config.salt), iterations: config.iterations, verifier: sealedToB64(config.verifier) },
    files: (filesReq.result as FileRecord[])
      .filter((f) => f.owner)
      .map((f) => ({ id: f.id, owner: f.owner, meta: sealedToB64(f.meta), body: sealedToB64(f.body) })),
    docs: docs.map(([n, s]) => [n, sealedToB64(s)]),
  };
}

/**
 * Restores a backup in one transaction: into an empty browser ("restored"), or merged into the same vault ("merged").
 * A backup of a different vault is refused before anything is written.
 */
export async function importVault(raw: unknown): Promise<"restored" | "merged"> {
  const b = raw as Partial<VaultBackup> | null;
  if (!b || b.kind !== "medidx-vault" || b.version !== 1 || !b.config || !Array.isArray(b.files) || !Array.isArray(b.docs))
    throw new Error(INVALID_BACKUP);
  if (b.files.length > MAX_BACKUP_FILES || b.docs.length > MAX_BACKUP_DOCS) throw new Error(INVALID_BACKUP);
  const iterations = b.config.iterations;
  if (typeof iterations !== "number" || !Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS)
    throw new Error(INVALID_BACKUP);
  const config: VaultConfig = { salt: fromB64(b.config.salt), iterations, verifier: sealedFromB64(b.config.verifier) };
  if (config.salt.length !== SALT_BYTES) throw new Error(INVALID_BACKUP);
  const hex64 = /^[0-9a-f]{64}$/;
  const files: FileRecord[] = b.files.map((f) => {
    if (typeof f?.id !== "string" || !UUID.test(f.id) || typeof f.owner !== "string" || !hex64.test(f.owner)) throw new Error(INVALID_BACKUP);
    return { id: f.id, owner: f.owner, meta: sealedFromB64(f.meta), body: sealedFromB64(f.body) };
  });
  const docs = b.docs.map((d) => {
    if (!Array.isArray(d) || typeof d[0] !== "string" || !/^wellbeing:[0-9a-f]{64}$/.test(d[0])) throw new Error(INVALID_BACKUP);
    return [d[0], sealedFromB64(d[1])] as const;
  });

  const tx = (await db()).transaction([META, FILES, DOCS], "readwrite");
  const existing = tx.objectStore(META).get("config");
  let outcome: "restored" | "merged" = "restored";
  let mismatch = false;
  existing.onsuccess = () => {
    const current = existing.result as VaultConfig | undefined;
    if (current) {
      // The salt is public (it's in every backup), so "same vault" also needs the same settings and verifier.
      const same =
        sameBytes(current.salt, config.salt) &&
        current.iterations === config.iterations &&
        sameBytes(current.verifier.iv, config.verifier.iv) &&
        sameBytes(new Uint8Array(current.verifier.data), new Uint8Array(config.verifier.data));
      if (!same) {
        mismatch = true;
        return tx.abort();
      }
      outcome = "merged";
    } else tx.objectStore(META).add(config, "config");
    files.forEach((f) => tx.objectStore(FILES).put(f));
    docs.forEach(([name, sealed]) => tx.objectStore(DOCS).put(sealed, name));
  };
  try {
    await done(tx);
  } catch (e) {
    if (mismatch) throw new DifferentVaultError();
    throw e; // e.g. storage full: reported as itself, not as "different vault"
  }
  return outcome;
}

/** Raw stored records (or the store's keys), for tests that check nothing readable is at rest. */
export async function rawRecords(store: typeof FILES | typeof DOCS, keysOnly = false): Promise<unknown[]> {
  return run(store, "readonly", (s) => (keysOnly ? s.getAllKeys() : s.getAll()));
}

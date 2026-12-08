import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { KDF_ITERATIONS, deriveKey, open, randomSalt, seal } from "./crypto";
import {
  DifferentVaultError,
  FileTooLargeError,
  MAX_FILE_BYTES,
  exportVault,
  importVault,
  WrongPassphraseError,
  addFile,
  canOpenInline,
  createVault,
  deleteFile,
  deleteOrphans,
  deletePatientData,
  findOrphans,
  listFiles,
  loadWellbeing,
  rawRecords,
  readFile,
  resetVault,
  saveWellbeing,
  unlockVault,
  vaultExists,
} from "./vault";

const FAST = 1000; // PBKDF2 iterations for tests only; real vaults use KDF_ITERATIONS
const BACKUP_ITERATIONS = 100_000; // restore refuses weaker settings

/** Writes a raw value into a store, as a tampered file or disk edit could. */
function rawPut(store: string, value: unknown, key: string) {
  return new Promise<void>((resolve, reject) => {
    const req = indexedDB.open("medidx-vault");
    req.onsuccess = () => {
      const tx = req.result.transaction(store, "readwrite");
      tx.objectStore(store).put(value, key);
      tx.oncomplete = () => {
        req.result.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}
const text = (s: string) => new TextEncoder().encode(s);
const PASS = "correct horse battery";

/** Everything stored, with binary fields as byte lists, for "is anything readable at rest" checks. */
async function storedAsText() {
  const all = [...(await rawRecords("files")), ...(await rawRecords("docs")), ...(await rawRecords("docs", true))];
  return JSON.stringify(all, (_k, v) =>
    v instanceof ArrayBuffer ? Array.from(new Uint8Array(v)) : ArrayBuffer.isView(v) ? Array.from(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) : v,
  );
}
const asBytes = (s: string) => Array.from(text(s)).join(",");

describe("crypto", () => {
  it("defaults to at least 600k PBKDF2 iterations", () => {
    expect(KDF_ITERATIONS).toBeGreaterThanOrEqual(600_000);
  });

  it("round-trips, and only with the right passphrase", async () => {
    const salt = randomSalt();
    const key = await deriveKey(PASS, salt, FAST);
    const sealed = await seal(key, text("lab result: Hb 9.1"));
    expect(new TextDecoder().decode(await open(key, sealed))).toBe("lab result: Hb 9.1");
    const wrong = await deriveKey("wrong passphrase", salt, FAST);
    await expect(open(wrong, sealed)).rejects.toThrow();
  });

  it("detects tampering and never reuses an IV", async () => {
    const key = await deriveKey(PASS, randomSalt(), FAST);
    const a = await seal(key, text("same"));
    const b = await seal(key, text("same"));
    expect(a.iv).not.toEqual(b.iv);
    const bytes = new Uint8Array(a.data.slice(0));
    bytes[0] ^= 1;
    await expect(open(key, { iv: a.iv, data: bytes.buffer })).rejects.toThrow();
  });
});

describe("opening decrypted files", () => {
  it("only passive formats open in a tab; anything that can run script downloads", () => {
    for (const t of ["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "text/plain", "text/plain;charset=utf-8"])
      expect(canOpenInline(t), t).toBe(true);
    for (const t of ["image/svg+xml", "text/html", "application/xhtml+xml", "text/xml", "application/xml", "application/json", "", "IMAGE/SVG+XML"])
      expect(canOpenInline(t), t).toBe(false);
  });
});

describe("vault", () => {
  beforeEach(async () => {
    await resetVault();
  });

  it("is created once and unlocks only with its passphrase", async () => {
    expect(await vaultExists()).toBe(false);
    await createVault(PASS, FAST);
    expect(await vaultExists()).toBe(true);
    await expect(createVault("another passphrase", FAST)).rejects.toThrow(/already exists/);
    await expect(unlockVault("not it")).rejects.toBeInstanceOf(WrongPassphraseError);
    await expect(unlockVault(PASS)).resolves.toBeDefined();
  });

  it("stores nothing readable at rest: not the file name, content, wellbeing text, or whose data it is", async () => {
    const keys = await createVault(PASS, FAST);
    await addFile(keys, "patient-7", { name: "Jane-Doe-MRI.pdf", type: "application/pdf", bytes: text("SECRET-CONTENT") });
    await saveWellbeing(keys, "patient-7", { note: "felt hopeless after argument" });
    const raw = await storedAsText();
    for (const secret of ["Jane-Doe", "SECRET-CONTENT", "hopeless", "patient-7"]) {
      expect(raw, secret).not.toContain(secret);
      expect(raw, secret).not.toContain(asBytes(secret));
    }
  });

  it("lists, reads and deletes per patient", async () => {
    const keys = await createVault(PASS, FAST);
    const id = await addFile(keys, "p1", { name: "ecg.png", type: "image/png", bytes: text("png-bytes") });
    await addFile(keys, "p2", { name: "other.txt", type: "text/plain", bytes: text("x") });

    const files = await listFiles(keys, "p1");
    expect(files.map((f) => f.name)).toEqual(["ecg.png"]);
    expect(files[0]).toMatchObject({ type: "image/png", size: 9 });
    expect(new TextDecoder().decode(await (await readFile(keys, id)).arrayBuffer())).toBe("png-bytes");

    await deleteFile(id);
    expect(await listFiles(keys, "p1")).toEqual([]);
    expect(await listFiles(keys, "p2")).toHaveLength(1);
  });

  it("deletes a person's files and wellbeing record together", async () => {
    const keys = await createVault(PASS, FAST);
    await addFile(keys, "p1", { name: "a.txt", type: "text/plain", bytes: text("a") });
    await saveWellbeing(keys, "p1", { x: 1 });
    await saveWellbeing(keys, "p2", { x: 2 });
    expect(await loadWellbeing(keys, "p1")).toEqual({ x: 1 });
    await deletePatientData(keys, "p1");
    expect(await listFiles(keys, "p1")).toEqual([]);
    expect(await loadWellbeing(keys, "p1")).toBeUndefined();
    expect(await loadWellbeing(keys, "p2")).toEqual({ x: 2 });
  });

  it("finds data left by people who no longer exist, and deletes it only when asked", async () => {
    const keys = await createVault(PASS, FAST);
    await addFile(keys, "gone", { name: "a.txt", type: "text/plain", bytes: text("a") });
    await saveWellbeing(keys, "gone", { x: 1 });
    await saveWellbeing(keys, "kept", { x: 2 });
    const orphans = await findOrphans(keys, ["kept"]);
    expect(orphans.files).toHaveLength(1);
    expect(orphans.docs).toHaveLength(1);
    expect(await loadWellbeing(keys, "gone")).toEqual({ x: 1 }); // nothing deleted yet
    await deleteOrphans(orphans);
    expect(await findOrphans(keys, ["kept"])).toEqual({ files: [], docs: [] });
    expect(await loadWellbeing(keys, "kept")).toEqual({ x: 2 });
  });

  it("a record moved under another person's name no longer decrypts (bound to its slot)", async () => {
    const keys = await createVault(PASS, FAST);
    await saveWellbeing(keys, "p1", { who: "p1" });
    await saveWellbeing(keys, "p2", { who: "p2" });
    const [nameA, nameB] = (await rawRecords("docs", true)) as string[];
    const [valueA] = await rawRecords("docs");
    // Copy the first record's ciphertext into the second slot, as a tampered backup or disk edit could.
    await rawPut("docs", valueA, nameB);
    void nameA;
    const results = await Promise.allSettled([loadWellbeing(keys, "p1"), loadWellbeing(keys, "p2")]);
    // The untouched record still opens; the moved one is refused instead of showing as the other person's.
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("still opens records saved before slot binding existed", async () => {
    const keys = await createVault(PASS, FAST);
    await saveWellbeing(keys, "p1", { x: 1 });
    const [name] = (await rawRecords("docs", true)) as string[];
    await rawPut("docs", await seal(keys.enc, text(JSON.stringify({ legacy: true }))), name); // old format: no slot binding
    expect(await loadWellbeing(keys, "p1")).toEqual({ legacy: true });
  });

  it("backs up and restores into an empty browser; the passphrase still unlocks it", async () => {
    const keys = await createVault(PASS, BACKUP_ITERATIONS);
    await addFile(keys, "p1", { name: "ecg.png", type: "image/png", bytes: text("png-bytes") });
    await saveWellbeing(keys, "p1", { mood: 3 });
    const backup = JSON.parse(JSON.stringify(await exportVault())); // as it would travel in a file
    const asText = JSON.stringify(backup);
    expect(asText).not.toContain("ecg.png");
    expect(asText).not.toContain("png-bytes");

    await resetVault();
    expect(await importVault(backup)).toBe("restored");
    const again = await unlockVault(PASS);
    expect((await listFiles(again, "p1")).map((f) => f.name)).toEqual(["ecg.png"]);
    expect(await loadWellbeing(again, "p1")).toEqual({ mood: 3 });
  });

  it("merges a backup of the same vault, and refuses one from a different vault without changing anything", async () => {
    const keys = await createVault(PASS, BACKUP_ITERATIONS);
    await saveWellbeing(keys, "p1", { v: 1 });
    const same = await exportVault();
    expect(await importVault(same)).toBe("merged");
    expect(await loadWellbeing(keys, "p1")).toEqual({ v: 1 });

    await resetVault();
    const other = await createVault("a different passphrase", BACKUP_ITERATIONS);
    await saveWellbeing(other, "p9", { v: 9 });
    await expect(importVault(same)).rejects.toBeInstanceOf(DifferentVaultError);
    expect(await loadWellbeing(other, "p9")).toEqual({ v: 9 });
  });

  it("'same vault' needs the same salt, settings and verifier, not just the (public) salt", async () => {
    await createVault(PASS, BACKUP_ITERATIONS);
    const b = (await exportVault())!;
    const forged = { ...b, config: { ...b.config, verifier: { ...b.config.verifier, data: btoa("x".repeat(31)) } } };
    await expect(importVault(forged)).rejects.toBeInstanceOf(DifferentVaultError);
    await expect(importVault({ ...b, config: { ...b.config, iterations: b.config.iterations + 1 } })).rejects.toBeInstanceOf(DifferentVaultError);
  });

  it("rejects malformed or hostile backups", async () => {
    await createVault(PASS, BACKUP_ITERATIONS);
    const b = (await exportVault())!;
    await resetVault();
    await expect(importVault({ kind: "medidx-vault", version: 1, config: { salt: "!!" } })).rejects.toThrow(/not a valid/i);
    await expect(importVault({ hello: "world" })).rejects.toThrow(/not a valid/i);
    // Settings that would freeze or weaken unlocking
    await expect(importVault({ ...b, config: { ...b.config, iterations: 2 ** 31 } })).rejects.toThrow(/not a valid/i);
    await expect(importVault({ ...b, config: { ...b.config, iterations: 10 } })).rejects.toThrow(/not a valid/i);
    await expect(importVault({ ...b, config: { ...b.config, salt: btoa("short") } })).rejects.toThrow(/not a valid/i);
    // Ids must look like ours
    const file = { id: "../../etc", owner: "a".repeat(64), meta: b.config.verifier, body: b.config.verifier };
    await expect(importVault({ ...b, files: [file] })).rejects.toThrow(/not a valid/i);
    expect(await vaultExists()).toBe(false); // nothing written
  });

  it("rejects files over the size limit", async () => {
    const keys = await createVault(PASS, FAST);
    const big = { name: "huge.dcm", type: "application/dicom", bytes: new Uint8Array(MAX_FILE_BYTES + 1) };
    await expect(addFile(keys, "p1", big)).rejects.toBeInstanceOf(FileTooLargeError);
  });
});

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { VaultKeys } from "../vault/crypto";
import type { Patient } from "../engine/types";
import { currentVaultKey, lockVault, releaseDecrypted, setVaultKey, touchVault, trackDecrypted, useVaultKey } from "../vault/session";
import { MAX_FILE_BYTES, addFile, canOpenInline, createVault, deleteFile, deleteOrphans, findOrphans, listFiles, readFile, resetVault, unlockVault, vaultExists, type Orphans, type StoredFile } from "../vault/vault";

const MIN_PASSPHRASE = 10;
const ACCEPT = "application/pdf,image/*,text/plain,text/csv,.dcm,.xml,.json,.doc,.docx";

const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Imported medical files for this person, encrypted in this browser. */
export function FilesPanel({ patient }: { patient: Patient }) {
  return (
    <section className="card files">
      <div className="card-head">
        <h2>Medical files</h2>
        <span className="small muted">Encrypted on this device · AES-256-GCM</span>
      </div>
      <div className="card-body">
        <VaultGate>{(key, onError) => <FileList key={patient.id} cryptoKey={key} patient={patient} onError={onError} />}</VaultGate>
      </div>
    </section>
  );
}

/**
 * After unlock: offers to delete encrypted items whose person no longer exists (deleted while the vault was locked,
 * or dropped by an import). Never deletes without asking.
 */
export function VaultHousekeeping({ patientIds }: { patientIds: string[] }) {
  const keys = useVaultKey();
  const [orphans, setOrphans] = useState<Orphans | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const roster = patientIds.join("|");

  useEffect(() => {
    if (!keys) return setOrphans(null);
    let live = true;
    findOrphans(keys, roster ? roster.split("|") : [])
      .then((o) => live && setOrphans(o))
      .catch(() => live && setOrphans(null));
    return () => {
      live = false;
    };
  }, [keys, roster]);

  const count = orphans ? orphans.files.length + orphans.docs.length : 0;
  if (!keys || dismissed || count === 0) return null;
  return (
    <div className="alert caution reminders" role="status">
      <span className="icon" aria-hidden>
        🔒
      </span>
      <span className="t">
        {count} encrypted item{count > 1 ? "s" : ""} belong{count > 1 ? "" : "s"} to people no longer in MediDx
      </span>
      <span className="a">
        Left by a deletion while the vault was locked, or by an import.{" "}
        <button className="btn danger sm" onClick={() => deleteOrphans(orphans!).then(() => setOrphans({ files: [], docs: [] }))}>
          Delete them
        </button>{" "}
        <button className="btn ghost sm" onClick={() => setDismissed(true)}>
          Keep for now
        </button>
      </span>
    </div>
  );
}

/**
 * Shows the create or unlock form until the vault is open, then renders `children` with the key.
 * Shared by medical files and the wellbeing app (same vault, same passphrase).
 */
export function VaultGate({ children }: { children(key: VaultKeys, onError: (m: string | null) => void): ReactNode }) {
  const key = useVaultKey();
  const [exists, setExists] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    vaultExists()
      .then(setExists)
      .catch(() => setError("Encrypted storage is unavailable in this browser (private mode or storage blocked)."));
  }, [key]);

  return (
    <>
      {error && <p className="files-error" role="alert">{error}</p>}
      {exists === null && !error && <div className="muted small">Checking encrypted storage…</div>}
      {exists === false && <CreateVault onError={setError} />}
      {exists && !key && <Unlock onError={setError} onReset={() => setExists(false)} />}
      {exists && key && children(key, setError)}
    </>
  );
}

function CreateVault({ onError }: { onError(m: string | null): void }) {
  const [pass, setPass] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const problem =
    pass.length < MIN_PASSPHRASE ? `Use at least ${MIN_PASSPHRASE} characters.` : pass !== again ? "The passphrases don't match." : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (problem) return;
    setBusy(true);
    onError(null);
    try {
      setVaultKey(await createVault(pass));
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="vault-form" onSubmit={submit}>
      <p className="small">
        Medical files and wellbeing records are encrypted with a key made from a passphrase you choose. Set one to start.
      </p>
      <label>
        Passphrase
        <input type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} />
      </label>
      <label>
        Repeat passphrase
        <input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
      </label>
      {pass && problem && <div className="small muted">{problem}</div>}
      <p className="small files-warn">If you forget the passphrase, the files cannot be recovered by anyone.</p>
      <button className="btn primary" disabled={!!problem || busy}>
        {busy ? "Creating…" : "Create encrypted vault"}
      </button>
    </form>
  );
}

function Unlock({ onError, onReset }: { onError(m: string | null): void; onReset(): void }) {
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    onError(null);
    try {
      setVaultKey(await unlockVault(pass));
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
      setPass("");
    }
  }

  return (
    <form className="vault-form" onSubmit={submit}>
      <label>
        Passphrase
        <input type="password" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} autoFocus />
      </label>
      <button className="btn primary" disabled={!pass || busy}>
        {busy ? "Unlocking…" : "Unlock files"}
      </button>
      <div className="small muted">
        Forgot it?{" "}
        {confirmReset ? (
          <>
            This deletes every stored file.{" "}
            <button
              type="button"
              className="btn danger sm"
              onClick={async () => {
                await resetVault();
                onError(null);
                onReset();
              }}
            >
              Delete vault
            </button>{" "}
            <button type="button" className="btn ghost sm" onClick={() => setConfirmReset(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className="btn ghost sm" onClick={() => setConfirmReset(true)}>
            Reset vault…
          </button>
        )}
      </div>
    </form>
  );
}

function FileList({ cryptoKey, patient, onError }: { cryptoKey: VaultKeys; patient: Patient; onError(m: string | null): void }) {
  const [files, setFiles] = useState<StoredFile[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const refresh = () =>
    listFiles(cryptoKey, patient.id)
      .then(setFiles)
      .catch(() => onError("Could not read the stored files."));
  useEffect(() => {
    void refresh();
  }, [cryptoKey, patient.id]);

  async function importFiles(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    onError(null);
    touchVault();
    const failed: string[] = [];
    for (const f of Array.from(list)) {
      try {
        await addFile(cryptoKey, patient.id, { name: f.name, type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) });
      } catch (err) {
        failed.push((err as Error).name === "QuotaExceededError" ? `${f.name}: browser storage is full` : (err as Error).message);
      }
    }
    if (failed.length) onError(`Not imported: ${failed.join("; ")}`);
    setBusy(false);
    await refresh();
  }

  async function show(f: StoredFile, download: boolean) {
    touchVault();
    // A blob URL runs with this app's origin: anything that could carry script (SVG, HTML, XML…) is only ever
    // downloaded, as an opaque type, never rendered here.
    const inline = !download && canOpenInline(f.type);
    try {
      const blob = await readFile(cryptoKey, f.id);
      // The vault may have locked while decrypting: then show nothing.
      if (!currentVaultKey()) return;
      const url = URL.createObjectURL(inline ? blob : new Blob([blob], { type: "application/octet-stream" }));
      // Keep a handle on the tab (only passive formats get here) so locking the vault can close it again,
      // but cut its link back to this app.
      let tab: Window | null = null;
      if (inline) tab = window.open(url, "_blank");
      if (tab) tab.opener = null;
      if (!tab) {
        const a = document.createElement("a");
        a.href = url;
        if (inline) a.target = "_blank";
        else a.download = f.name;
        a.rel = "noopener";
        a.click();
      }
      trackDecrypted(url, tab);
      // Downloads only need the copy briefly; tabs keep theirs until the vault locks.
      if (!inline) setTimeout(() => releaseDecrypted(url), 60_000);
    } catch {
      onError(`Could not decrypt ${f.name}.`);
    }
  }

  return (
    <div className="file-list">
      <div className="files-actions">
        <label className={`btn primary ${busy ? "disabled" : ""}`}>
          {busy ? "Encrypting…" : "Import files"}
          <input
            type="file"
            multiple
            accept={ACCEPT}
            hidden
            disabled={busy}
            onChange={(e) => {
              void importFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <button className="btn ghost" onClick={lockVault}>
          Lock
        </button>
      </div>
      <p className="small muted">
        Up to {MAX_FILE_BYTES / 1024 / 1024} MB each. Files stay encrypted in this browser: they are not exported, not sent to the AI, and
        the vault locks after 15 minutes idle.
      </p>
      {files === null ? (
        <div className="muted small">Decrypting list…</div>
      ) : files.length === 0 ? (
        <div className="muted small">No files for {patient.name} yet.</div>
      ) : (
        <ul className="files-ul">
          {files.map((f) => (
            <li key={f.id}>
              <span className="fname" title={f.name}>
                {f.name}
              </span>
              <span className="small muted">
                {size(f.size)} · {new Date(f.addedAt).toLocaleDateString()}
              </span>
              <span className="acts">
                {canOpenInline(f.type) && (
                  <button className="btn sm" onClick={() => show(f, false)}>
                    Open
                  </button>
                )}
                <button className="btn sm" onClick={() => show(f, true)}>
                  Download
                </button>
                {confirmId === f.id ? (
                  <button
                    className="btn danger sm"
                    onClick={async () => {
                      await deleteFile(f.id);
                      setConfirmId(null);
                      await refresh();
                    }}
                  >
                    Confirm
                  </button>
                ) : (
                  <button className="btn ghost danger sm" onClick={() => setConfirmId(f.id)}>
                    Delete
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

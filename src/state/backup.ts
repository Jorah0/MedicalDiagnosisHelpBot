import { isAppState, type AppState } from "./store";

/**
 * The export file: records (as before) plus the encrypted vault (files and wellbeing records, still encrypted).
 * Older exports held only the records; they still import.
 */
export interface BackupFile {
  kind: "medidx-backup";
  version: 1;
  state: AppState;
  /** VaultBackup from src/vault, or null when there is no vault. Validated when restored. */
  vault: unknown;
}

export const makeBackup = (state: AppState, vault: unknown): BackupFile => ({ kind: "medidx-backup", version: 1, state, vault: vault ?? null });

export function parseBackup(raw: unknown): { state: AppState; vault: unknown } {
  const b = raw as Partial<BackupFile> | null;
  if (b && b.kind === "medidx-backup" && b.version === 1 && isAppState(b.state)) return { state: b.state, vault: b.vault ?? null };
  if (isAppState(raw)) return { state: raw, vault: null };
  throw new Error("Unrecognised file");
}

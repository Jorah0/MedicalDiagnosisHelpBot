import type { VaultKeys } from "./crypto";
import { useSyncExternalStore } from "react";

/** Locks the vault after this long without use. */
export const AUTO_LOCK_MS = 15 * 60 * 1000;

// The unlocked key lives only in memory: a reload or the auto-lock timer forgets it.
let key: VaultKeys | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

let everUnlocked = false;

export function setVaultKey(k: VaultKeys) {
  key = k;
  everUnlocked = true;
  touchVault();
  emit();
}

/** True once the vault has been unlocked in this page session (so a later lock can say what it paused). */
export const wasUnlockedThisSession = () => everUnlocked;

/** Decrypted copies handed to the browser (blob URLs) and the tabs showing them. */
const decrypted: { url: string; tab: { closed: boolean; close(): void } | null }[] = [];

/** Registers a decrypted copy so locking can take it away again. `tab` is null for a download. */
export function trackDecrypted(url: string, tab: { closed: boolean; close(): void } | null) {
  decrypted.push({ url, tab });
}

/** Frees one decrypted copy early (e.g. a download that has started). */
export function releaseDecrypted(url: string) {
  const i = decrypted.findIndex((d) => d.url === url);
  if (i >= 0) decrypted.splice(i, 1);
  URL.revokeObjectURL(url);
}

/** The key right now (it may have locked while something was being decrypted). */
export const currentVaultKey = () => key;

export function lockVault() {
  key = null;
  clearTimeout(timer);
  // Locking also closes tabs we opened on decrypted files and frees their in-memory copies.
  for (const d of decrypted.splice(0)) {
    if (d.tab && !d.tab.closed) d.tab.close();
    URL.revokeObjectURL(d.url);
  }
  emit();
}

/** Restarts the auto-lock countdown; call on every vault operation. */
export function touchVault() {
  if (!key) return;
  clearTimeout(timer);
  timer = setTimeout(lockVault, AUTO_LOCK_MS);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The current key, or null while locked. Re-renders on lock/unlock. */
export const useVaultKey = () => useSyncExternalStore(subscribe, () => key);

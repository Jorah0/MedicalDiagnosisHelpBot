import { afterEach, describe, expect, it, vi } from "vitest";
import type { VaultKeys } from "./crypto";
import { AUTO_LOCK_MS, lockVault, setVaultKey, trackDecrypted } from "./session";

const fakeKeys = {} as VaultKeys;

describe("vault session", () => {
  afterEach(() => {
    lockVault();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("locking closes tabs showing decrypted files and drops their in-memory copies", () => {
    const revoke = vi.fn();
    vi.stubGlobal("URL", { revokeObjectURL: revoke });
    setVaultKey(fakeKeys);
    const tab = { closed: false, close: vi.fn() };
    trackDecrypted("blob:one", tab);
    trackDecrypted("blob:two", null); // a download: no tab, but the URL still gets revoked
    lockVault();
    expect(tab.close).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledWith("blob:one");
    expect(revoke).toHaveBeenCalledWith("blob:two");
  });

  it("the idle auto-lock closes them too", () => {
    vi.useFakeTimers();
    vi.stubGlobal("URL", { revokeObjectURL: vi.fn() });
    setVaultKey(fakeKeys);
    const tab = { closed: false, close: vi.fn() };
    trackDecrypted("blob:x", tab);
    vi.advanceTimersByTime(AUTO_LOCK_MS + 1);
    expect(tab.close).toHaveBeenCalledOnce();
  });
});

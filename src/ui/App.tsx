import { useEffect, useMemo, useState } from "react";
import { analyzeHousehold, type HouseholdResult } from "../engine/household";
import type { Analysis } from "../engine/types";
import { analyzer } from "../kb";
import { makeBackup, parseBackup } from "../state/backup";
import { useAppState } from "../state/store";
import { exportVault, importVault } from "../vault/vault";
import { lockVault, touchVault } from "../vault/session";
import { Disclaimer } from "./Disclaimer";
import { VaultHousekeeping } from "./FilesPanel";
import { HouseholdView } from "./HouseholdView";
import { Intake } from "./Intake";
import { Reminders } from "./mind/EventHelper";
import { MindApp } from "./mind/MindApp";
import { PatientBar } from "./PatientBar";
import { Results } from "./Results";
import { Sidebar } from "./Sidebar";

/** Backups larger than this are refused before reading (25 MB files, base64-encoded, plus records). */
const MAX_BACKUP_FILE_BYTES = 1024 * 1024 * 1024;

export function App() {
  const [state, dispatch] = useAppState();
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<(ReturnType<typeof parseBackup> & { fileName: string }) | null>(null);

  // Any click or key press counts as activity, so the vault only auto-locks when the app is really idle.
  useEffect(() => {
    window.addEventListener("pointerdown", touchVault);
    window.addEventListener("keydown", touchVault);
    // Leaving or reloading the page locks the vault, which also closes tabs showing decrypted files.
    window.addEventListener("pagehide", lockVault);
    return () => {
      window.removeEventListener("pointerdown", touchVault);
      window.removeEventListener("keydown", touchVault);
      window.removeEventListener("pagehide", lockVault);
    };
  }, []);

  // Household members get household-adjusted analyses (plus household alerts); everyone else is analysed alone.
  const { analyses, households } = useMemo(() => {
    const analyses: Record<string, Analysis> = {};
    const households: Record<string, HouseholdResult> = {};
    for (const h of state.households) {
      const members = state.patients.filter((p) => p.groupId === h.id);
      if (!members.length) continue;
      const res = analyzeHousehold(analyzer, members);
      households[h.id] = res;
      for (const m of members) analyses[m.id] = { ...res.analyses[m.id], alerts: [...res.alerts, ...res.analyses[m.id].alerts] };
    }
    for (const p of state.patients) analyses[p.id] ??= analyzer.analyze(p);
    return { analyses, households };
  }, [state.patients, state.households]);

  const patient = state.patients.find((p) => p.id === state.selectedId);
  const household = state.households.find((h) => h.id === state.householdView);

  /** Records plus the encrypted vault (files and wellbeing records stay encrypted in the file). */
  const exportJson = async () => {
    let vault = null;
    try {
      vault = await exportVault();
    } catch {
      setNotice("Backed up the records only: encrypted storage could not be read in this browser.");
    }
    const blob = new Blob([JSON.stringify(makeBackup(state, vault))], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `medidx-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    // Revoking in the same tick can cancel the download in some browsers.
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };
  /** All or nothing: the vault part is restored first, and a refusal leaves the current records untouched. */
  const importJson = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (file.size > MAX_BACKUP_FILE_BYTES) return setNotice("Could not restore: the file is too large to be a MediDx backup.");
      try {
        // Validate now; replace only after the user confirms.
        setPendingRestore({ ...parseBackup(JSON.parse(await file.text())), fileName: file.name });
      } catch (e) {
        setNotice(`Could not restore: ${(e as Error).message}`);
      }
    };
    input.click();
  };
  const confirmRestore = async () => {
    if (!pendingRestore) return;
    const { state: restored, vault } = pendingRestore;
    setPendingRestore(null);
    try {
      // Vault first: if it's refused, the current records stay untouched.
      const outcome = vault ? await importVault(vault) : null;
      dispatch({ type: "replaceAll", state: restored });
      setNotice(
        outcome === "restored"
          ? "Restored. Unlock the encrypted files and wellbeing records with the passphrase they were saved under."
          : outcome === "merged"
            ? "Restored, and merged the backup's encrypted items into this vault."
            : "Restored the records (this backup had no encrypted files or wellbeing records).",
      );
    } catch (e) {
      setNotice(`Could not restore: ${(e as Error).message}`);
    }
  };

  return (
    <div className="app">
      <Disclaimer />
      <Sidebar state={state} analyses={analyses} dispatch={dispatch} />
      <main className="main">
        {notice && (
          <div className="alert caution" style={{ margin: "12px 16px 0" }} role="status">
            <span className="icon" aria-hidden>
              ℹ️
            </span>
            <span className="t">{notice}</span>
            <button className="btn ghost sm" style={{ justifySelf: "start" }} onClick={() => setNotice(null)}>
              Dismiss
            </button>
          </div>
        )}
        {pendingRestore && (
          <div className="alert urgent" style={{ margin: "12px 16px 0" }} role="alertdialog" aria-labelledby="restore-title">
            <span className="icon" aria-hidden>
              ⚠️
            </span>
            <span className="t" id="restore-title">
              Replace {state.patients.length} {state.patients.length === 1 ? "person" : "people"} with {pendingRestore.state.patients.length} from “
              {pendingRestore.fileName}”?
            </span>
            <span className="a">
              The current records are replaced{pendingRestore.vault ? "; encrypted items are added to this browser's vault" : ""}.{" "}
              <button className="btn sm" onClick={exportJson}>
                Back up current first
              </button>{" "}
              <button className="btn danger sm" onClick={confirmRestore}>
                Replace
              </button>{" "}
              <button className="btn ghost sm" onClick={() => setPendingRestore(null)}>
                Cancel
              </button>
            </span>
          </div>
        )}
        <Reminders patients={state.patients} />
        <VaultHousekeeping patientIds={state.patients.map((p) => p.id)} />
        {state.mode === "mind" && patient ? (
          <>
            <PatientBar patient={patient} state={state} dispatch={dispatch} onExport={exportJson} onImport={importJson} onNotice={setNotice} />
            <MindApp key={patient.id} patient={patient} dispatch={dispatch} />
          </>
        ) : household ? (
          <HouseholdView
            household={household}
            members={state.patients.filter((p) => p.groupId === household.id)}
            result={households[household.id]}
            state={state}
            dispatch={dispatch}
          />
        ) : patient ? (
          <>
            <PatientBar patient={patient} state={state} dispatch={dispatch} onExport={exportJson} onImport={importJson} onNotice={setNotice} />
            <div className="workspace">
              {/* Keyed by patient so local UI state (tabs, search, drawer) resets on switch. */}
              <Intake key={patient.id} patient={patient} analysis={analyses[patient.id]} dispatch={dispatch} />
              <Results key={`r-${patient.id}`} patient={patient} analysis={analyses[patient.id]} dispatch={dispatch} />
            </div>
          </>
        ) : (
          <div className="empty" style={{ marginTop: 80 }}>
            <p>No one selected.</p>
            <button className="btn primary" onClick={() => dispatch({ type: "addPatient" })}>
              Add a person
            </button>
          </div>
        )}
      </main>
    </div>
  );
}

import { useState } from "react";
import type { Patient, Sex } from "../engine/types";
import type { AppState, Dispatch } from "../state/store";
import { useVaultKey } from "../vault/session";
import { deletePatientData } from "../vault/vault";

interface Props {
  patient: Patient;
  state: AppState;
  dispatch: Dispatch;
  onExport(): void;
  onImport(): void;
  /** Shows a message in the app's notice area. */
  onNotice(message: string): void;
}

/** Name, age, sex and household of the selected person, plus print/export/import/delete. */
export function PatientBar({ patient, state, dispatch, onExport, onImport, onNotice }: Props) {
  const update = (patch: Partial<Patient>) => dispatch({ type: "updatePatient", id: patient.id, patch });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const keys = useVaultKey();

  return (
    <header className="topbar">
      {/* The sidebar (with its app switch) is hidden on phones; this one replaces it there. */}
      <div className="app-switch phone-app-switch" role="group" aria-label="Application">
        {(
          [
            ["dx", "Diagnosis"],
            ["mind", "Wellbeing"],
          ] as const
        ).map(([mode, label]) => (
          <button key={mode} aria-pressed={(state.mode ?? "dx") === mode} onClick={() => dispatch({ type: "setMode", mode })}>
            {label}
          </button>
        ))}
      </div>
      {/* Sidebar is hidden on narrow screens; this switcher replaces it. */}
      <select
        className="btn mobile-only"
        aria-label="Switch person"
        value={patient.id}
        onChange={(e) => {
          const v = e.target.value;
          if (v.startsWith("hh:")) dispatch({ type: "showHousehold", id: v.slice(3) });
          else if (v === "__add") dispatch({ type: "addPatient" });
          else dispatch({ type: "select", id: v });
        }}
      >
        {state.patients.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
        {state.households.map((h) => (
          <option key={h.id} value={`hh:${h.id}`}>
            ⌂ {h.name}
          </option>
        ))}
        <option value="__add">+ Add person</option>
      </select>
      <input
        className="title"
        style={{ width: `${Math.max(10, patient.name.length + 2)}ch` }}
        value={patient.name}
        aria-label="Patient name"
        onChange={(e) => update({ name: e.target.value })}
      />
      <label className="field-inline">
        Age
        <input
          type="number"
          min={0}
          max={120}
          value={patient.age ?? ""}
          onChange={(e) => update({ age: e.target.value === "" ? undefined : Math.max(0, Math.min(120, +e.target.value)) })}
        />
      </label>
      <label className="field-inline">
        Sex
        <select
          title="Anatomical sex: used for conditions like pregnancy or testicular torsion. Choose Unspecified if unsure; then nothing is ruled out."
          value={patient.sex ?? ""} onChange={(e) => update({ sex: (e.target.value || undefined) as Sex | undefined })}>
          <option value="">Unspecified</option>
          <option value="female">Female</option>
          <option value="male">Male</option>
        </select>
      </label>
      <label className="field-inline">
        Household
        <select
          value={patient.groupId ?? ""}
          onChange={(e) => {
            if (e.target.value === "__new")
              dispatch({ type: "addHousehold", name: `${patient.name.split(" ")[0]}'s household`, memberId: patient.id });
            else update({ groupId: e.target.value || undefined });
          }}
        >
          <option value="">None</option>
          {state.households.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
          <option value="__new">+ New household…</option>
        </select>
      </label>
      <span className="spacer" />
      <span className="no-print" style={{ display: "flex", gap: 6 }}>
        <button className="btn ghost" onClick={() => window.print()}>
          Print summary
        </button>
        <button className="btn ghost" onClick={onExport} title="Download a backup: records, plus encrypted files and wellbeing records (still encrypted)">
          Back up
        </button>
        <button className="btn ghost" onClick={onImport} title="Restore from a MediDx backup file (replaces the current records)">
          Restore
        </button>
        {/* Inline confirmation: confirm() is blocked in sandboxed previews. */}
        {confirmDelete ? (
          <>
            <button
              className="btn danger"
              onClick={() => {
                setConfirmDelete(false);
                const { id, name } = patient;
                dispatch({ type: "removePatient", id });
                // Their encrypted files and wellbeing record go too. While locked they can't be found (they're filed
                // under a passphrase-derived tag); the next unlock offers to delete them.
                if (keys) deletePatientData(keys, id).catch(() => onNotice(`${name} was removed, but their encrypted files could not be deleted. Try again from the vault notice after reload.`));
              }}
            >
              Confirm delete
            </button>
            <button className="btn ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button className="btn ghost danger" onClick={() => setConfirmDelete(true)}>
            Delete
          </button>
        )}
      </span>
    </header>
  );
}

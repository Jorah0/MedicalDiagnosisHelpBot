import { useState } from "react";
import type { Patient } from "../../engine/types";
import type { VaultKeys } from "../../vault/crypto";
import { DEFAULT_CRISIS_LINE, crisisLine, safetyConcern, type PsychRecord } from "../../psych/model";
import type { Dispatch } from "../../state/store";
import { lockVault, useVaultKey } from "../../vault/session";
import { VaultGate } from "../FilesPanel";
import { AppointmentsPanel, CopingExercises, CopingPanel, CrisisCard } from "./EventHelper";
import { CheckinPanel, EventsPanel, QuestionnairePanel } from "./Tracker";
import { usePsychRecord } from "./usePsychRecord";

type Tab = "checkin" | "questionnaires" | "events" | "appointments" | "coping";
const TABS: [Tab, string][] = [
  ["checkin", "Check-in & trend"],
  ["questionnaires", "Questionnaires"],
  ["events", "Events"],
  ["appointments", "Appointments"],
  ["coping", "Coping & safety plan"],
];

/** The wellbeing app: psychology tracking and event help for the selected person, all encrypted in the vault. */
export function MindApp({ patient, dispatch }: { patient: Patient; dispatch: Dispatch }) {
  const [tab, setTab] = useState<Tab>("checkin");
  const key = useVaultKey();
  return (
    <div className="mind">
      <div className="mind-nav">
        <div className="tabs" role="tablist">
          {TABS.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={`tab ${tab === id ? "active" : ""}`} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        <button className="btn danger help-now" onClick={() => setTab("coping")}>
          Need help now
        </button>
      </div>
      {/* Crisis help never waits for a passphrase: shown here whenever the vault is locked. */}
      {tab === "coping" && !key && (
        <>
          <CrisisCard line={DEFAULT_CRISIS_LINE} />
          <CopingExercises />
          <p className="small muted">Unlock below to see and edit your personal safety plan.</p>
        </>
      )}
      <VaultGate>{(k) => <MindContent key={patient.id} tab={tab} setTab={setTab} patient={patient} dispatch={dispatch} cryptoKey={k} />}</VaultGate>
    </div>
  );
}

function MindContent({
  tab,
  setTab,
  patient,
  dispatch,
  cryptoKey,
}: {
  tab: Tab;
  setTab(t: Tab): void;
  patient: Patient;
  dispatch: Dispatch;
  cryptoKey: VaultKeys;
}) {
  const { record, error, update } = usePsychRecord(patient.id, cryptoKey);
  if (error && !record) return <p className="files-error" role="alert">{error}</p>;
  if (!record) return <div className="muted small">Decrypting {patient.name}'s wellbeing record…</div>;

  return (
    <>
      {error && <p className="files-error" role="alert">{error}</p>}
      <SafetyBanner record={record} onOpen={() => setTab("coping")} />
      <div className="mind-toolbar small muted">
        Wellbeing record for <b>{patient.name}</b> · encrypted ·{" "}
        <button className="btn ghost sm" onClick={lockVault}>
          Lock
        </button>
      </div>
      {tab === "checkin" && <CheckinPanel record={record} update={update} onLowMood={() => setTab("coping")} />}
      {tab === "questionnaires" && (
        <QuestionnairePanel record={record} update={update} patient={patient} dispatch={dispatch} onSafety={() => setTab("coping")} />
      )}
      {tab === "events" && <EventsPanel record={record} update={update} />}
      {tab === "appointments" && <AppointmentsPanel record={record} update={update} />}
      {tab === "coping" && <CopingPanel record={record} update={update} />}
    </>
  );
}

/** Persistent safety prompt after a self-harm answer in the last 14 days, or a very low recent mood. */
function SafetyBanner({ record, onOpen }: { record: PsychRecord; onOpen(): void }) {
  const concern = safetyConcern(record, Date.now());
  if (!concern) return null;
  const selfHarm = concern === "self-harm";
  return (
    <div className={`alert ${selfHarm ? "emergency" : "caution"}`} role={selfHarm ? "alert" : "status"}>
      <span className="icon" aria-hidden>
        {selfHarm ? "⛔" : "ℹ️"}
      </span>
      <span className="t">{selfHarm ? "Thoughts of self-harm were reported on a PHQ-9 in the last 14 days" : "Mood has been very low recently"}</span>
      <span className="a">
        {crisisLine(record.safetyPlan)}. If in immediate danger, call your local emergency number.{" "}
        <button className="btn sm" onClick={onOpen}>
          Coping & safety plan
        </button>
      </span>
    </div>
  );
}

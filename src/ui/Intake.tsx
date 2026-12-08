import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { VITAL_THRESHOLDS as T, findingApplies } from "../engine/evidence";
import type { Analysis, BodySystem, Finding, FindingState, HistoryKind, Patient, Vitals } from "../engine/types";
import { findingById, historyById, kb } from "../kb";
import type { Dispatch } from "../state/store";
import { BodyMap } from "./BodyMap";
import { FilesPanel } from "./FilesPanel";
import { matchesQuery, SYSTEM_LABELS } from "./format";
import { TriToggle } from "./TriToggle";

interface PanelProps {
  patient: Patient;
  analysis: Analysis;
  dispatch: Dispatch;
}

type Tab = "body" | "symptoms" | "history" | "vitals" | "files";

export function Intake({ patient, analysis, dispatch }: PanelProps) {
  const [tab, setTab] = useState<Tab>("body");
  const findingCount = Object.keys(patient.findings).length;
  const vitalCount = Object.values(patient.vitals).filter((v) => v !== undefined).length + (patient.onsetDays !== undefined ? 1 : 0);
  const tabButton = (id: Tab, label: string, count: number) => (
    <button role="tab" aria-selected={tab === id} className={`tab ${tab === id ? "active" : ""}`} onClick={() => setTab(id)}>
      {label} {count > 0 && <span className="count">{count}</span>}
    </button>
  );
  return (
    <div className="col intake">
      <div className="tabs" role="tablist">
        {tabButton("body", "Body map", 0)}
        {tabButton("symptoms", "Symptoms", findingCount)}
        {tabButton("history", "History", patient.history.length)}
        {tabButton("vitals", "Vitals", vitalCount)}
        {tabButton("files", "Files 🔒", 0)}
      </div>
      {tab === "body" && <BodyMap patient={patient} analysis={analysis} dispatch={dispatch} />}
      {tab === "symptoms" && <SymptomsPanel patient={patient} analysis={analysis} dispatch={dispatch} />}
      {tab === "history" && <HistoryPanel patient={patient} dispatch={dispatch} />}
      {tab === "vitals" && <VitalsPanel patient={patient} dispatch={dispatch} />}
      {tab === "files" && <FilesPanel patient={patient} />}
    </div>
  );
}

function SymptomsPanel({ patient, analysis, dispatch }: PanelProps) {
  const [query, setQuery] = useState("");
  const [system, setSystem] = useState<BodySystem | null>(null);
  const setFinding = (findingId: string, state: FindingState | null) => dispatch({ type: "setFinding", id: patient.id, findingId, state });

  const evidence = Object.entries(analysis.evidence);
  const recorded = evidence
    .filter(([, e]) => e.source === "reported" || e.state === "present")
    .sort(([, a], [, b]) => (a.state === b.state ? 0 : a.state === "present" ? -1 : 1));
  const measuredNormal = evidence.filter(([id, e]) => e.source === "vitals" && e.state === "absent" && id !== "hypothermia");

  const systems = useMemo(() => [...new Set(kb.findings.filter((f) => f.group !== "duration").map((f) => f.system))], []);
  const visible = kb.findings.filter(
    (f) =>
      f.group !== "duration" &&
      (!system || f.system === system) &&
      (findingApplies(f, patient.sex) || patient.findings[f.id] !== undefined) &&
      matchesQuery(query, f.label, f.synonyms),
  );
  const bySystem = new Map<BodySystem, Finding[]>();
  for (const f of visible) {
    if (!bySystem.has(f.system)) bySystem.set(f.system, []);
    bySystem.get(f.system)!.push(f);
  }

  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>Recorded findings</h2>
          {recorded.length > 0 && (
            <button className="btn ghost sm" onClick={() => dispatch({ type: "clearFindings", id: patient.id })}>
              Clear all
            </button>
          )}
        </div>
        <div className="card-body">
          {recorded.length === 0 ? (
            <div className="muted small">Nothing recorded yet. Search below, or answer the suggested questions on the right.</div>
          ) : (
            <div className="chips">
              {recorded.map(([id, e]) => (
                <span key={id} className={`chip ${e.state === "present" ? "on" : "neg"}`} title={e.source !== "reported" ? `Derived from ${e.source}` : undefined}>
                  {e.state === "absent" && "No "}
                  {findingById[id]?.label ?? id}
                  {e.source !== "reported" && <span className="small">· {e.source}</span>}
                  {e.source === "reported" && (
                    <button className="x" aria-label={`Clear ${findingById[id]?.label}`} onClick={() => setFinding(id, null)}>
                      ×
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}
          {measuredNormal.length > 0 && (
            <div className="small muted" style={{ marginTop: 8 }}>
              Normal on measurement: {measuredNormal.map(([id]) => findingById[id]?.label.replace(/\s*\(.*\)/, "").toLowerCase()).join(", ")}
            </div>
          )}
        </div>
      </section>
      <section className="card">
        <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <input
            className="search"
            placeholder="Search symptoms, e.g. “short of breath”, “tummy pain”, “rash”…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search symptoms"
          />
          <div className="chips">
            <button className={`chip ${system ? "" : "on"}`} onClick={() => setSystem(null)}>
              All
            </button>
            {systems.map((s) => (
              <button key={s} className={`chip ${system === s ? "on" : ""}`} onClick={() => setSystem(system === s ? null : s)}>
                {SYSTEM_LABELS[s] ?? s}
              </button>
            ))}
          </div>
          <div>
            {[...bySystem.entries()].map(([s, list]) => (
              <div key={s}>
                <div className="system-head">{SYSTEM_LABELS[s] ?? s}</div>
                {list.map((f) => {
                  const ev = analysis.evidence[f.id];
                  return (
                    <div key={f.id} className="finding-row">
                      <div className="label">
                        {f.label}
                        {ev && ev.source !== "reported" && (
                          <div className="src">
                            Auto from {ev.source}: {ev.state === "present" ? "yes" : "no"} (answer to override)
                          </div>
                        )}
                      </div>
                      <TriToggle value={patient.findings[f.id]} onChange={(v) => setFinding(f.id, v)} label={f.label} />
                    </div>
                  );
                })}
              </div>
            ))}
            {visible.length === 0 && <div className="empty">No matching findings. Try a different word.</div>}
          </div>
        </div>
      </section>
    </>
  );
}

const HISTORY_SECTIONS: [HistoryKind, string][] = [
  ["condition", "Existing diagnoses"],
  ["medication", "Current medications"],
  ["status", "Status & family history"],
  ["exposure", "Exposures & lifestyle"],
];

function HistoryPanel({ patient, dispatch }: Omit<PanelProps, "analysis">) {
  const [query, setQuery] = useState("");
  const toggle = (historyId: string) => dispatch({ type: "toggleHistory", id: patient.id, historyId });
  const lowerLabel = (id: string) => findingById[id]?.label.toLowerCase();

  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>On record</h2>
        </div>
        <div className="card-body">
          {patient.history.length === 0 ? (
            <div className="muted small">
              Add existing diagnoses, medications and exposures. They change baseline risk, enable flare-ups (e.g. COPD exacerbation), and
              can account for chronic symptoms.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {patient.history.map((id) => {
                const h = historyById[id];
                const accounts = Object.keys(h?.explains ?? {}).map(lowerLabel).filter(Boolean);
                return (
                  <div key={id} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                    <span className="chip on">
                      {h?.label ?? id}
                      <button className="x" aria-label={`Remove ${h?.label}`} onClick={() => toggle(id)}>
                        ×
                      </button>
                    </span>
                    <span className="small muted" style={{ paddingTop: 3 }}>
                      {accounts.length > 0 && (
                        <>
                          Can account for: {accounts.slice(0, 4).join(", ")}
                          {accounts.length > 4 ? "…" : ""}.{" "}
                        </>
                      )}
                      {h?.masks?.length ? <>Can mask: {h.masks.map(lowerLabel).join(", ")}.</> : null}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
      <section className="card">
        <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <input
            className="search"
            placeholder="Search diagnoses, drugs (e.g. “lisinopril”), exposures…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search history"
          />
          {HISTORY_SECTIONS.map(([kind, title]) => {
            const items = kb.history.filter((h) => h.kind === kind && matchesQuery(query, h.label, h.synonyms));
            if (!items.length) return null;
            return (
              <div key={kind}>
                <div className="system-head">{title}</div>
                <div className="chips" style={{ marginTop: 6 }}>
                  {items.map((h) => {
                    const on = patient.history.includes(h.id);
                    return (
                      <button key={h.id} className={`chip ${on ? "on" : ""}`} aria-pressed={on} onClick={() => toggle(h.id)}>
                        {on ? "✓ " : "+ "}
                        {h.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}

/** Number input that keeps the user's partial typing (e.g. "37.") while syncing to external changes. */
function NumberInput({ value, onChange, step = "any", label }: { value?: number; onChange(v?: number): void; step?: string; label: string }) {
  const show = (v?: number) => (v === undefined ? "" : String(Math.round(v * 10) / 10));
  const [text, setText] = useState(show(value));
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setText(show(value));
  }, [value]);
  return (
    <input
      type="number"
      inputMode="decimal"
      step={step}
      value={text}
      aria-label={label}
      onFocus={() => (editing.current = true)}
      onBlur={() => {
        editing.current = false;
        setText(show(value));
      }}
      onChange={(e) => {
        setText(e.target.value);
        const n = parseFloat(e.target.value);
        onChange(Number.isFinite(n) ? n : undefined);
      }}
    />
  );
}

const ONSET_PRESETS: [string, number][] = [
  ["Today", 0],
  ["2 days", 2],
  ["5 days", 5],
  ["2 weeks", 14],
  ["1 month", 30],
  ["3 months", 90],
];

function VitalsPanel({ patient, dispatch }: Omit<PanelProps, "analysis">) {
  const v = patient.vitals;
  const [fahrenheit, setFahrenheit] = useState(false);
  const [mmol, setMmol] = useState(false);
  const setVitals = (patch: Partial<Vitals>) => dispatch({ type: "setVitals", id: patient.id, vitals: { ...v, ...patch } });
  const setOnset = (onsetDays?: number) => dispatch({ type: "updatePatient", id: patient.id, patch: { onsetDays } });
  /** "" normal, "abn" abnormal, "crit" dangerous. */
  const flag = (abnormal: boolean, critical = false) => (abnormal ? (critical ? "crit" : "abn") : "");

  const vital = (label: string, cls: string, flagText: string, input: ReactNode, unit: ReactNode) => (
    <div className={`vital ${cls}`}>
      <label>{label}</label>
      <div className="row">
        {input}
        <span className="unit">{unit}</span>
      </div>
      {cls && <div className="flag">{flagText}</div>}
    </div>
  );

  const tempShown = v.tempC === undefined ? undefined : fahrenheit ? (v.tempC * 9) / 5 + 32 : v.tempC;
  const glucoseShown = v.glucose === undefined ? undefined : mmol ? v.glucose / 18 : v.glucose;

  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>Vital signs</h2>
          <span className="small muted">Abnormal values become findings automatically</span>
        </div>
        <div className="card-body vitals-grid">
          {vital(
            "Temperature",
            v.tempC === undefined ? "" : flag(v.tempC >= T.feverC || v.tempC < T.hypothermiaC, v.tempC >= 40.5 || v.tempC < 35),
            v.tempC !== undefined && v.tempC < T.hypothermiaC ? "Low" : "Fever",
            <NumberInput
              label="Temperature"
              value={tempShown}
              onChange={(n) => setVitals({ tempC: n === undefined ? undefined : fahrenheit ? ((n - 32) * 5) / 9 : n })}
            />,
            <button onClick={() => setFahrenheit(!fahrenheit)} title="Switch unit">
              {fahrenheit ? "°F" : "°C"}
            </button>,
          )}
          {vital(
            "Heart rate",
            v.heartRate === undefined ? "" : flag(v.heartRate > T.tachycardia, v.heartRate > 130 || v.heartRate < 40),
            v.heartRate !== undefined && v.heartRate < 40 ? "Very slow" : "Fast",
            <NumberInput label="Heart rate" value={v.heartRate} onChange={(n) => setVitals({ heartRate: n })} step="1" />,
            "bpm",
          )}
          {vital(
            "Respiratory rate",
            v.respRate === undefined ? "" : flag(v.respRate > T.tachypnea, v.respRate > 30 || v.respRate < 8),
            "Abnormal",
            <NumberInput label="Respiratory rate" value={v.respRate} onChange={(n) => setVitals({ respRate: n })} step="1" />,
            "/min",
          )}
          {vital(
            "SpO₂",
            v.spo2 === undefined ? "" : flag(v.spo2 < T.hypoxiaSpo2, v.spo2 < 92),
            "Low oxygen",
            <NumberInput label="Oxygen saturation" value={v.spo2} onChange={(n) => setVitals({ spo2: n })} step="1" />,
            "%",
          )}
          {vital(
            "Systolic BP",
            v.systolic === undefined ? "" : flag(v.systolic < T.hypotensionSys || v.systolic >= T.severeHtnSys, v.systolic < T.hypotensionSys),
            v.systolic !== undefined && v.systolic < T.hypotensionSys ? "Hypotension" : "Very high",
            <NumberInput label="Systolic blood pressure" value={v.systolic} onChange={(n) => setVitals({ systolic: n })} step="1" />,
            "mmHg",
          )}
          {vital(
            "Diastolic BP",
            v.diastolic === undefined ? "" : flag(v.diastolic >= T.severeHtnDia),
            "Very high",
            <NumberInput label="Diastolic blood pressure" value={v.diastolic} onChange={(n) => setVitals({ diastolic: n })} step="1" />,
            "mmHg",
          )}
          {vital(
            "Blood glucose",
            v.glucose === undefined ? "" : flag(v.glucose >= T.hyperglycemia || v.glucose < T.hypoglycemia, v.glucose < 54 || v.glucose >= 400),
            v.glucose !== undefined && v.glucose < T.hypoglycemia ? "Low" : "High",
            <NumberInput
              label="Blood glucose"
              value={glucoseShown}
              onChange={(n) => setVitals({ glucose: n === undefined ? undefined : mmol ? n * 18 : n })}
            />,
            <button onClick={() => setMmol(!mmol)} title="Switch unit">
              {mmol ? "mmol/L" : "mg/dL"}
            </button>,
          )}
        </div>
      </section>
      <section className="card">
        <div className="card-head">
          <h2>Timing</h2>
        </div>
        <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="field-inline">
            Symptoms started
            <NumberInput label="Days since onset" value={patient.onsetDays} onChange={setOnset} step="1" />
            days ago
          </div>
          <div className="chips">
            {ONSET_PRESETS.map(([label, days]) => (
              <button key={label} className={`chip ${patient.onsetDays === days ? "on" : ""}`} onClick={() => setOnset(days)}>
                {label}
              </button>
            ))}
            {patient.onsetDays !== undefined && (
              <button className="chip" onClick={() => setOnset(undefined)}>
                Clear
              </button>
            )}
          </div>
        </div>
      </section>
      <section className="card">
        <div className="card-head">
          <h2>Clinical notes</h2>
        </div>
        <div className="card-body">
          <textarea
            className="notes"
            placeholder="Free-text notes (not used by the model)"
            value={patient.notes ?? ""}
            onChange={(e) => dispatch({ type: "updatePatient", id: patient.id, patch: { notes: e.target.value } })}
          />
        </div>
      </section>
    </>
  );
}

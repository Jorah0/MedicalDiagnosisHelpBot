import { useState } from "react";
import type { Patient } from "../../engine/types";
import {
  EVENT_CATEGORIES,
  INSTRUMENTS,
  crisisLine,
  findingsFromAssessment,
  moodAfterEvents,
  newId,
  scoreAssessment,
  type Assessment,
  type EventCategory,
  type InstrumentId,
  type PsychRecord,
} from "../../psych/model";
import type { Dispatch } from "../../state/store";
import { TrendChart } from "./TrendChart";

export type Update = (change: (r: PsychRecord) => PsychRecord) => void;

const when = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
/** `<input type="datetime-local">` value in local time. */
export const toLocalInput = (ms: number) => {
  const d = new Date(ms);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

function Scale({ label, value, onChange, low, high }: { label: string; value: number; onChange(v: number): void; low: string; high: string }) {
  return (
    <label className="scale">
      <span>
        {label} <output>{value}</output>
      </span>
      <input type="range" min={0} max={10} step={1} value={value} aria-valuetext={`${value} of 10`} onChange={(e) => onChange(+e.target.value)} />
      <span className="ends small muted">
        <span>{low}</span>
        <span>{high}</span>
      </span>
    </label>
  );
}

// Check-ins ------------------------------------------------------------------------

export function CheckinPanel({ record, update, onLowMood }: { record: PsychRecord; update: Update; onLowMood(): void }) {
  const [mood, setMood] = useState(5);
  const [anxiety, setAnxiety] = useState(5);
  const [energy, setEnergy] = useState(5);
  const [sleep, setSleep] = useState("");
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState<number | null>(null);
  const rows = [...record.checkins].sort((a, b) => b.at - a.at);

  function save() {
    const sleepHours = sleep === "" ? undefined : Math.max(0, Math.min(24, +sleep));
    update((r) => ({ ...r, checkins: [...r.checkins, { id: newId(), at: Date.now(), mood, anxiety, energy, sleepHours, note: note.trim() || undefined }] }));
    setNote("");
    setSaved(mood);
  }

  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>How are you right now?</h2>
          <span className="small muted">Daily check-in</span>
        </div>
        <div className="card-body checkin-form">
          <Scale label="Mood" value={mood} onChange={setMood} low="0 worst" high="10 best" />
          <Scale label="Anxiety" value={anxiety} onChange={setAnxiety} low="0 calm" high="10 extreme" />
          <Scale label="Energy" value={energy} onChange={setEnergy} low="0 none" high="10 full" />
          <label className="field">
            Sleep last night (hours)
            <input type="number" min={0} max={24} step={0.5} value={sleep} onChange={(e) => setSleep(e.target.value)} />
          </label>
          <label className="field wide">
            Note (optional)
            <textarea className="notes" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What's on your mind? Anything that happened?" />
          </label>
          <div className="row-actions">
            <button className="btn primary" onClick={save}>
              Save check-in
            </button>
            {saved !== null && <span className="small muted">Saved.</span>}
          </div>
          {saved !== null && saved <= 2 && (
            <div className="alert caution" role="status">
              <span className="icon" aria-hidden>
                ℹ️
              </span>
              <span className="t">That sounds like a hard day.</span>
              <span className="a">
                Quick breathing and grounding exercises, and your safety plan, are one click away.{" "}
                <button className="btn sm" onClick={onLowMood}>
                  Open coping tools
                </button>
              </span>
            </div>
          )}
        </div>
      </section>
      <section className="card">
        <div className="card-head">
          <h2>Trend</h2>
          <span className="small muted">Mood and anxiety, 0–10</span>
        </div>
        <div className="card-body">
          <TrendChart checkins={record.checkins} events={record.events} />
          {rows.length > 0 && (
            <table className="matrix data-table">
              <caption className="small muted">All check-ins</caption>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Mood</th>
                  <th>Anxiety</th>
                  <th>Energy</th>
                  <th>Sleep</th>
                  <th>Note</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td>{when(c.at)}</td>
                    <td>{c.mood}</td>
                    <td>{c.anxiety}</td>
                    <td>{c.energy ?? "—"}</td>
                    <td>{c.sleepHours ?? "—"}</td>
                    <td className="note-cell">{c.note ?? ""}</td>
                    <td>
                      <button
                        className="btn ghost sm"
                        aria-label={`Delete check-in from ${when(c.at)}`}
                        onClick={() => update((r) => ({ ...r, checkins: r.checkins.filter((x) => x.id !== c.id) }))}
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </>
  );
}

// Questionnaires -------------------------------------------------------------------

export function QuestionnairePanel({
  record,
  update,
  patient,
  dispatch,
  onSafety,
}: {
  record: PsychRecord;
  update: Update;
  patient: Patient;
  dispatch: Dispatch;
  onSafety(): void;
}) {
  const [instrument, setInstrument] = useState<InstrumentId | null>(null);
  const [answers, setAnswers] = useState<(number | undefined)[]>([]);
  const [resultId, setResultId] = useState<string | null>(null);
  const [added, setAdded] = useState(false);

  const start = (id: InstrumentId) => {
    setInstrument(id);
    setAnswers(Array(INSTRUMENTS[id].items.length).fill(undefined));
    setResultId(null);
    setAdded(false);
  };
  const complete = answers.length > 0 && answers.every((a) => a !== undefined);
  const result = record.assessments.find((a) => a.id === resultId);
  const history = [...record.assessments].sort((a, b) => b.at - a.at);

  function submit() {
    if (!instrument || !complete) return;
    const a: Assessment = { id: newId(), at: Date.now(), instrument, answers: answers as number[] };
    update((r) => ({ ...r, assessments: [...r.assessments, a] }));
    setResultId(a.id);
    setInstrument(null);
  }

  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>Questionnaires</h2>
          <span className="small muted">Validated screening tools · not a diagnosis</span>
        </div>
        <div className="card-body">
          <div className="row-actions">
            {(Object.keys(INSTRUMENTS) as InstrumentId[]).map((id) => (
              <button key={id} className={`btn ${instrument === id ? "primary" : ""}`} onClick={() => start(id)}>
                Start {INSTRUMENTS[id].name}
              </button>
            ))}
          </div>
          {instrument && (
            <form
              className="questionnaire"
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              <p>
                <b>{INSTRUMENTS[instrument].stem}</b>
              </p>
              {INSTRUMENTS[instrument].items.map((item, i) => (
                <fieldset key={i}>
                  <legend>
                    {i + 1}. {item}
                  </legend>
                  <div className="options">
                    {INSTRUMENTS[instrument].options.map((o) => (
                      <label key={o.value} className={answers[i] === o.value ? "on" : ""}>
                        <input
                          type="radio"
                          name={`q${i}`}
                          checked={answers[i] === o.value}
                          onChange={() => setAnswers((prev) => prev.map((v, j) => (j === i ? o.value : v)))}
                        />
                        {o.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
              <button className="btn primary" disabled={!complete}>
                {complete ? "Score it" : `Answer all ${answers.length} questions`}
              </button>
            </form>
          )}
          {result && <AssessmentResult a={result} record={record} added={added} onSafety={onSafety} onAdd={() => {
            dispatch({ type: "setFindings", id: patient.id, findings: findingsFromAssessment(result.instrument, result.answers) });
            setAdded(true);
          }} />}
        </div>
      </section>
      {history.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h2>Score history</h2>
          </div>
          <div className="card-body">
            <table className="matrix data-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Questionnaire</th>
                  <th>Score</th>
                  <th>Severity</th>
                </tr>
              </thead>
              <tbody>
                {history.map((a) => {
                  const s = scoreAssessment(a.instrument, a.answers);
                  return (
                    <tr key={a.id}>
                      <td>{when(a.at)}</td>
                      <td>{INSTRUMENTS[a.instrument].name}</td>
                      <td>
                        {s.total} / {s.max}
                      </td>
                      <td>
                        {s.band}
                        {s.selfHarmRisk && <span className="pill emergent">self-harm item</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

function AssessmentResult({ a, record, added, onAdd, onSafety }: { a: Assessment; record: PsychRecord; added: boolean; onAdd(): void; onSafety(): void }) {
  const s = scoreAssessment(a.instrument, a.answers);
  const findings = Object.keys(findingsFromAssessment(a.instrument, a.answers));
  return (
    <div className="assessment-result">
      <div className="big-pct">
        {s.total}
        <small> / {s.max}</small>
      </div>
      <div>
        <b>{INSTRUMENTS[a.instrument].name}</b>: {s.band}
      </div>
      {s.selfHarmRisk && (
        <div className="alert emergency" role="alert">
          <span className="icon" aria-hidden>
            ⛔
          </span>
          <span className="t">Thoughts of self-harm were reported</span>
          <span className="a">
            Talk about this today. {crisisLine(record.safetyPlan)}. If in immediate danger, call your local emergency number.{" "}
            <button className="btn sm" onClick={onSafety}>
              Open safety plan
            </button>
          </span>
        </div>
      )}
      {findings.length > 0 && (
        <>
          <button className="btn sm" onClick={onAdd} disabled={added}>
            {added ? "Added to diagnosis findings" : `Add ${findings.length} finding${findings.length > 1 ? "s" : ""} to the diagnosis record`}
          </button>
          <p className="small files-warn">
            The diagnosis record is stored unencrypted in this browser, next to the person's name, and its findings are sent if you use AI
            second opinion. Questionnaire answers stay encrypted unless you add them here.
          </p>
        </>
      )}
      <p className="small muted">Screening scores guide a conversation with a clinician; they do not diagnose.</p>
    </div>
  );
}

// Life events ------------------------------------------------------------------------

export function EventsPanel({ record, update }: { record: PsychRecord; update: Update }) {
  const [at, setAt] = useState(() => toLocalInput(Date.now()));
  const [category, setCategory] = useState<EventCategory>("stressor");
  const [title, setTitle] = useState("");
  const [intensity, setIntensity] = useState(3);
  const rows = [...record.events].sort((a, b) => b.at - a.at);
  const patterns = moodAfterEvents(record.checkins, record.events);

  function add() {
    const time = new Date(at).getTime();
    if (!title.trim() || !Number.isFinite(time)) return;
    update((r) => ({ ...r, events: [...r.events, { id: newId(), at: time, category, title: title.trim(), intensity }] }));
    setTitle("");
  }

  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>Log an event</h2>
          <span className="small muted">Stressors, triggers and good moments</span>
        </div>
        <div className="card-body event-form">
          <label className="field">
            When
            <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
          </label>
          <label className="field">
            Kind
            <select value={category} onChange={(e) => setCategory(e.target.value as EventCategory)}>
              {EVENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="field wide">
            What happened
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. argument at work, poor night's sleep" />
          </label>
          <label className="field">
            Impact <output>{intensity}</output>
            <input type="range" min={1} max={5} value={intensity} onChange={(e) => setIntensity(+e.target.value)} aria-valuetext={`${intensity} of 5`} />
          </label>
          <div className="row-actions">
            <button className="btn primary" onClick={add} disabled={!title.trim()}>
              Add event
            </button>
          </div>
        </div>
      </section>
      <section className="card">
        <div className="card-head">
          <h2>Mood after events</h2>
          <span className="small muted">Average mood in the 2 days after, vs your overall average</span>
        </div>
        <div className="card-body">
          {patterns.length === 0 ? (
            <div className="muted small">Patterns appear once there are check-ins in the days after logged events.</div>
          ) : (
            <table className="matrix data-table">
              <thead>
                <tr>
                  <th>Kind</th>
                  <th>Events</th>
                  <th>Mood after</th>
                  <th>vs average</th>
                </tr>
              </thead>
              <tbody>
                {patterns.map((p) => (
                  <tr key={p.category}>
                    <td>{p.category}</td>
                    <td>{p.events}</td>
                    <td>{p.avgAfter.toFixed(1)}</td>
                    <td className={p.delta < -0.5 ? "neg" : p.delta > 0.5 ? "pos" : ""}>
                      {p.delta > 0 ? "+" : ""}
                      {p.delta.toFixed(1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="small muted">Patterns, not proof: a few weeks of daily check-ins make them meaningful.</p>
          {rows.length > 0 && (
            <ul className="files-ul">
              {rows.map((e) => (
                <li key={e.id}>
                  <span className="fname">
                    {e.title} <span className="pill neutral">{e.category}</span>
                  </span>
                  <span className="small muted">
                    {when(e.at)} · impact {e.intensity}/5
                  </span>
                  <span className="acts">
                    <button className="btn ghost danger sm" onClick={() => update((r) => ({ ...r, events: r.events.filter((x) => x.id !== e.id) }))}>
                      Delete
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  );
}

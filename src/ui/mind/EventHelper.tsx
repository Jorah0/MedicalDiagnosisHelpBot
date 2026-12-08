import { useEffect, useRef, useState } from "react";
import type { Patient } from "../../engine/types";
import {
  DEFAULT_CRISIS_LINE,
  crisisLine,
  dueReminders,
  newId,
  nextOccurrence,
  normalizePsychRecord,
  reminderNotice,
  remindersToNotify,
  type Appointment,
  type AppointmentKind,
  type PsychRecord,
  type SafetyPlan,
} from "../../psych/model";
import { useVaultKey, wasUnlockedThisSession } from "../../vault/session";
import { loadWellbeing } from "../../vault/vault";
import { toLocalInput, type Update } from "./Tracker";

// Coping ---------------------------------------------------------------------------

const BREATH_PHASES = ["Breathe in", "Hold", "Breathe out", "Hold"];
const PHASE_SECONDS = 4;

/** Box breathing: 4 s in, hold, out, hold. The circle grows and shrinks unless reduced motion is on. */
function BoxBreathing() {
  const [running, setRunning] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [running]);
  const phase = Math.floor(tick / PHASE_SECONDS) % 4;
  const left = PHASE_SECONDS - (tick % PHASE_SECONDS);
  return (
    <div className="breathing">
      <div className={`breath-circle ${running ? `phase-${phase}` : ""}`} aria-hidden />
      <div aria-live="polite" className="breath-text">
        {running ? (
          <>
            <b>{BREATH_PHASES[phase]}</b> <span className="muted">{left}</span>
          </>
        ) : (
          "Box breathing: 4 seconds in, hold, out, hold."
        )}
      </div>
      <button
        className={`btn ${running ? "" : "primary"}`}
        onClick={() => {
          setTick(0);
          setRunning(!running);
        }}
      >
        {running ? "Stop" : "Start breathing"}
      </button>
    </div>
  );
}

const GROUNDING = [
  "Name 5 things you can see.",
  "Name 4 things you can feel or touch.",
  "Name 3 things you can hear.",
  "Name 2 things you can smell.",
  "Name 1 thing you can taste.",
];

function Grounding() {
  const [step, setStep] = useState(0);
  const done = step >= GROUNDING.length;
  return (
    <div className="grounding">
      <div className="grounding-step" aria-live="polite">
        {done ? "Well done. Notice how you feel now." : GROUNDING[step]}
      </div>
      <div className="row-actions">
        {step > 0 && !done && (
          <button className="btn ghost" onClick={() => setStep(step - 1)}>
            Back
          </button>
        )}
        <button className="btn" onClick={() => setStep(done ? 0 : step + 1)}>
          {done ? "Start again" : "Next"}
        </button>
      </div>
    </div>
  );
}

const PLAN_SECTIONS: [keyof SafetyPlan, string, string][] = [
  ["warningSigns", "1. My warning signs", "Thoughts, moods or situations that tell me a crisis may be starting"],
  ["copingSteps", "2. Things I can do on my own", "Activities that help me take my mind off things"],
  ["distractions", "3. People and places that distract me", "Who I can be with, where I can go"],
  ["helpers", "4. People I can ask for help", "Names and phone numbers"],
  ["professionals", "5. Professionals I can contact", "Therapist, doctor, urgent care, with phone numbers"],
  ["safeEnvironment", "6. Making my surroundings safe", "Steps to keep myself safe (e.g. medicines locked away)"],
];

/** Crisis guidance. Shown without the vault so help is never behind a passphrase. */
export function CrisisCard({ line, onEdit }: { line: string; onEdit?(value: string): void }) {
  return (
    <section className="card crisis" aria-labelledby="crisis-title">
      <div className="card-body">
        <h2 id="crisis-title">If you might act on thoughts of harming yourself</h2>
        <p>
          <b>Call your local emergency number now</b> if you are in immediate danger. Otherwise contact: <b>{line}</b>.
        </p>
        {onEdit && (
          <label className="field">
            My crisis line
            <input defaultValue={line === DEFAULT_CRISIS_LINE ? "" : line} placeholder={DEFAULT_CRISIS_LINE} onBlur={(e) => onEdit(e.target.value)} />
          </label>
        )}
      </div>
    </section>
  );
}

/** Breathing and grounding: need no stored data, so they work while the vault is locked. */
export function CopingExercises() {
  return (
    <div className="coping-grid">
      <section className="card">
        <div className="card-head">
          <h2>Breathe</h2>
        </div>
        <div className="card-body">
          <BoxBreathing />
        </div>
      </section>
      <section className="card">
        <div className="card-head">
          <h2>Ground yourself</h2>
          <span className="small muted">5-4-3-2-1</span>
        </div>
        <div className="card-body">
          <Grounding />
        </div>
      </section>
    </div>
  );
}

export function CopingPanel({ record, update }: { record: PsychRecord; update: Update }) {
  const plan = record.safetyPlan;
  const setPlan = (field: keyof SafetyPlan, value: string) => {
    if (plan[field] !== value) update((r) => ({ ...r, safetyPlan: { ...r.safetyPlan, [field]: value } }));
  };
  return (
    <>
      <CrisisCard line={crisisLine(plan)} onEdit={(v) => setPlan("crisisLine", v.trim())} />
      <CopingExercises />
      <SafetyPlanEditor plan={plan} setPlan={setPlan} />
    </>
  );
}

function SafetyPlanEditor({ plan, setPlan }: { plan: SafetyPlan; setPlan(field: keyof SafetyPlan, value: string): void }) {
  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>My safety plan</h2>
          <span className="small muted">Fill it in on a calm day; it saves as you go</span>
        </div>
        <div className="card-body safety-plan">
          {PLAN_SECTIONS.map(([field, title, hint]) => (
            <label key={field} className="field">
              <b>{title}</b>
              <span className="small muted">{hint}</span>
              <textarea className="notes" defaultValue={plan[field]} onBlur={(e) => setPlan(field, e.target.value)} />
            </label>
          ))}
        </div>
      </section>
    </>
  );
}

// Appointments & reminders -----------------------------------------------------------

const KINDS: AppointmentKind[] = ["therapy", "check-in", "medication", "other"];
const nextTime = nextOccurrence;

export function AppointmentsPanel({ record, update }: { record: PsychRecord; update: Update }) {
  const [at, setAt] = useState(() => toLocalInput(Date.now() + 60 * 60_000));
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<AppointmentKind>("therapy");
  const [daily, setDaily] = useState(false);
  const now = Date.now();
  const upcoming = record.appointments.filter((a) => a.daily || a.at >= now - 10 * 60_000).sort((a, b) => nextTime(a, now) - nextTime(b, now));
  const past = record.appointments.filter((a) => !a.daily && a.at < now - 10 * 60_000).sort((a, b) => b.at - a.at);

  function add() {
    const time = new Date(at).getTime();
    if (!title.trim() || !Number.isFinite(time)) return;
    update((r) => ({ ...r, appointments: [...r.appointments, { id: newId(), at: time, title: title.trim(), kind, daily: daily || undefined }] }));
    setTitle("");
  }
  const remove = (id: string) => update((r) => ({ ...r, appointments: r.appointments.filter((a) => a.id !== id) }));
  const row = (a: Appointment) => (
    <li key={a.id}>
      <span className="fname">
        {a.title} <span className="pill neutral">{a.kind}</span>
        {a.daily && <span className="pill neutral">daily</span>}
      </span>
      <span className="small muted">
        {a.daily
          ? `Every day at ${new Date(a.at).toLocaleTimeString(undefined, { timeStyle: "short" })}`
          : new Date(a.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
      </span>
      <span className="acts">
        <button className="btn ghost danger sm" onClick={() => remove(a.id)}>
          Delete
        </button>
      </span>
    </li>
  );

  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>Add an appointment or reminder</h2>
        </div>
        <div className="card-body event-form">
          <label className="field">
            When
            <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
          </label>
          <label className="field">
            Kind
            <select value={kind} onChange={(e) => setKind(e.target.value as AppointmentKind)}>
              {KINDS.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label className="field wide">
            What
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Session with Dr. Lee, evening sertraline" />
          </label>
          <label className="field check">
            <input type="checkbox" checked={daily} onChange={(e) => setDaily(e.target.checked)} /> Repeat every day
          </label>
          <div className="row-actions">
            <button className="btn primary" onClick={add} disabled={!title.trim()}>
              Add
            </button>
          </div>
          <p className="small muted wide">Reminders show at the top of MediDx from 15 minutes before, while the app is open and the vault is unlocked.</p>
          <DesktopAlerts />
        </div>
      </section>
      <section className="card">
        <div className="card-head">
          <h2>Upcoming</h2>
        </div>
        <div className="card-body">
          {upcoming.length ? <ul className="files-ul">{upcoming.map(row)}</ul> : <div className="muted small">Nothing scheduled.</div>}
          {past.length > 0 && (
            <details>
              <summary className="small muted">Past ({past.length})</summary>
              <ul className="files-ul">{past.map(row)}</ul>
            </details>
          )}
        </div>
      </section>
    </>
  );
}

/** Opt-in for system notifications when MediDx is in a background tab. */
function DesktopAlerts() {
  const supported = typeof Notification !== "undefined";
  const [permission, setPermission] = useState(supported ? Notification.permission : "denied");
  if (!supported) return <p className="small muted wide">This browser can't show desktop notifications.</p>;
  return (
    <div className="wide small row-actions">
      {permission === "granted" ? (
        <span className="muted">✓ Desktop alerts on: shown when MediDx is in a background tab. They say only "Reminder" and the time: no names, titles or kinds.</span>
      ) : permission === "denied" ? (
        <span className="muted">Desktop alerts are blocked in this browser's site settings.</span>
      ) : (
        <>
          <button className="btn sm" onClick={() => Notification.requestPermission().then(setPermission)}>
            Turn on desktop alerts
          </button>
          <span className="muted">For when MediDx is in a background tab. They say only "Reminder" and the time: no names, titles or kinds.</span>
        </>
      )}
    </div>
  );
}

const POLL_MS = 30_000;

/** App-wide reminder banner: checks everyone's appointments every 30 s while the vault is unlocked. */
export function Reminders({ patients }: { patients: Patient[] }) {
  const key = useVaultKey();
  const [due, setDue] = useState<{ id: string; who: string; a: Appointment; startsAt: number }[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const notified = useRef(new Set<string>());
  // Re-run only when people are added, removed or renamed, not on every record edit.
  const roster = patients.map((p) => `${p.id}\u0000${p.name}`).join("\u0001");

  useEffect(() => {
    if (!key) {
      setDue([]);
      return;
    }
    let live = true;
    const check = async () => {
      const now = Date.now();
      const found: typeof due = [];
      for (const entry of roster ? roster.split("\u0001") : []) {
        const [id, name] = entry.split("\u0000");
        const p = { id, name };
        try {
          const rec = normalizePsychRecord(await loadWellbeing(key, p.id));
          for (const d of dueReminders(rec.appointments, now))
            found.push({ id: `${d.appointment.id}@${d.startsAt}`, who: p.name, a: d.appointment, startsAt: d.startsAt });
        } catch {
          // A record that can't be read just has no reminders.
        }
      }
      if (!live) return;
      setDue(found);
      // Background tab: one desktop notification per occurrence (never for one already seen in the app),
      // if the user turned them on.
      const toNotify = remindersToNotify(
        found.map((d) => d.id),
        notified.current,
        document.hidden,
      );
      if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
      for (const d of found.filter((x) => toNotify.includes(x.id))) {
        const n = reminderNotice(d.a, d.startsAt, Date.now());
        try {
          new Notification(n.title, { body: n.body, tag: d.id });
        } catch {
          // Some browsers (e.g. Android Chrome) only allow notifications from a service worker; the in-app banner still shows.
        }
      }
    };
    void check();
    const t = setInterval(check, POLL_MS);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [key, roster]);

  if (!key)
    return wasUnlockedThisSession() ? (
      <div className="reminders-paused small" role="status">
        🔒 Vault locked: appointment reminders are paused until you unlock it again (Files or Wellbeing).
      </div>
    ) : null;

  const shown = due.filter((d) => !dismissed.has(d.id));
  if (!shown.length) return null;
  return (
    <div className="reminders" role="status" aria-live="polite">
      {shown.map((d) => {
        const mins = Math.round((d.startsAt - Date.now()) / 60_000);
        return (
          <div key={d.id} className="alert caution">
            <span className="icon" aria-hidden>
              ⏰
            </span>
            <span className="t">
              {d.a.title} ({d.a.kind}) · {d.who}
            </span>
            <span className="a">{mins > 0 ? `in ${mins} min` : mins === 0 ? "now" : `started ${-mins} min ago`}</span>
            <button className="btn ghost sm" style={{ justifySelf: "start" }} onClick={() => setDismissed(new Set(dismissed).add(d.id))}>
              Dismiss
            </button>
          </div>
        );
      })}
    </div>
  );
}

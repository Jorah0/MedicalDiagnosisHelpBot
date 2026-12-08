import type { FindingState } from "../engine/types";

/** Wellbeing record for one person. Stored encrypted in the vault as a single document. */
export interface PsychRecord {
  checkins: Checkin[];
  assessments: Assessment[];
  events: LifeEvent[];
  appointments: Appointment[];
  safetyPlan: SafetyPlan;
}

export interface Checkin {
  id: string;
  at: number;
  /** 0 (worst) – 10 (best). */
  mood: number;
  /** 0 (calm) – 10 (extreme). */
  anxiety: number;
  energy?: number;
  sleepHours?: number;
  note?: string;
}

export type InstrumentId = "phq9" | "gad7";

export interface Assessment {
  id: string;
  at: number;
  instrument: InstrumentId;
  answers: number[];
}

export const EVENT_CATEGORIES = ["stressor", "conflict", "loss", "health", "sleep", "substance", "positive", "other"] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export interface LifeEvent {
  id: string;
  at: number;
  category: EventCategory;
  title: string;
  /** 1 (minor) – 5 (major). */
  intensity: number;
  note?: string;
}

export type AppointmentKind = "therapy" | "check-in" | "medication" | "other";

export interface Appointment {
  id: string;
  at: number;
  title: string;
  kind: AppointmentKind;
  /** Repeats every day at the same time (e.g. medication). */
  daily?: boolean;
  note?: string;
}

/** Sections of the Stanley–Brown safety planning template, one item per line. */
export interface SafetyPlan {
  warningSigns: string;
  copingSteps: string;
  distractions: string;
  helpers: string;
  professionals: string;
  safeEnvironment: string;
  crisisLine: string;
}

export const DEFAULT_CRISIS_LINE = "988 Suicide & Crisis Lifeline (US) — or your local crisis line / emergency number";

export const emptyPsychRecord = (): PsychRecord => ({
  checkins: [],
  assessments: [],
  events: [],
  appointments: [],
  safetyPlan: { warningSigns: "", copingSteps: "", distractions: "", helpers: "", professionals: "", safeEnvironment: "", crisisLine: DEFAULT_CRISIS_LINE },
});

/**
 * Accepts a stored record from any earlier version: missing parts get defaults, and malformed entries are dropped
 * so one bad item can't crash the app (or hide the safety banner).
 */
export function normalizePsychRecord(raw: unknown): PsychRecord {
  const base = emptyPsychRecord();
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Partial<Record<keyof PsychRecord, unknown>>;
  const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
  const num = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
  const has = (x: Record<string, unknown>) => typeof x.id === "string" && num(x.at, 0, 8.64e15);
  return {
    checkins: list(r.checkins).filter((c) => has(c) && num(c.mood, 0, 10) && num(c.anxiety, 0, 10)) as unknown as Checkin[],
    assessments: list(r.assessments).filter((a) => {
      if (!has(a) || (a.instrument !== "phq9" && a.instrument !== "gad7") || !Array.isArray(a.answers)) return false;
      try {
        scoreAssessment(a.instrument, a.answers as number[]);
        return true;
      } catch {
        return false;
      }
    }) as unknown as Assessment[],
    events: list(r.events).filter((e) => has(e) && typeof e.title === "string") as unknown as LifeEvent[],
    appointments: list(r.appointments).filter((a) => has(a) && typeof a.title === "string") as unknown as Appointment[],
    safetyPlan: { ...base.safetyPlan, ...(r.safetyPlan && typeof r.safetyPlan === "object" ? (r.safetyPlan as Partial<SafetyPlan>) : {}) },
  };
}

/** The crisis line to show: the person's own, or the default when left blank. */
export const crisisLine = (plan: SafetyPlan) => plan.crisisLine.trim() || DEFAULT_CRISIS_LINE;

const SELF_HARM_WINDOW_MS = 14 * 86_400_000;
const LOW_MOOD_WINDOW_MS = 3 * 86_400_000;

/**
 * Whether to show the persistent safety banner. Any PHQ-9 in the last 14 days with a self-harm answer counts,
 * so a later retake can't quietly clear it; otherwise a very low mood (≤ 2) in the last 3 days.
 */
export function safetyConcern(record: PsychRecord, now: number): "self-harm" | "low-mood" | null {
  const recentSelfHarm = record.assessments.some(
    (a) => a.instrument === "phq9" && now - a.at <= SELF_HARM_WINDOW_MS && scoreAssessment("phq9", a.answers).selfHarmRisk,
  );
  if (recentSelfHarm) return "self-harm";
  return record.checkins.some((c) => c.mood <= 2 && now - c.at <= LOW_MOOD_WINDOW_MS) ? "low-mood" : null;
}

// Questionnaires ---------------------------------------------------------------
// PHQ-9 and GAD-7 (Spitzer, Williams, Kroenke et al.) are in the public domain: no permission is needed to reproduce them.

const FREQUENCY = [
  { value: 0, label: "Not at all" },
  { value: 1, label: "Several days" },
  { value: 2, label: "More than half the days" },
  { value: 3, label: "Nearly every day" },
];

export const INSTRUMENTS = {
  phq9: {
    name: "PHQ-9 (depression)",
    stem: "Over the last 2 weeks, how often have you been bothered by any of the following problems?",
    options: FREQUENCY,
    items: [
      "Little interest or pleasure in doing things",
      "Feeling down, depressed, or hopeless",
      "Trouble falling or staying asleep, or sleeping too much",
      "Feeling tired or having little energy",
      "Poor appetite or overeating",
      "Feeling bad about yourself — or that you are a failure or have let yourself or your family down",
      "Trouble concentrating on things, such as reading the newspaper or watching television",
      "Moving or speaking so slowly that other people could have noticed? Or the opposite — being so fidgety or restless that you have been moving around a lot more than usual",
      "Thoughts that you would be better off dead or of hurting yourself in some way",
    ],
    // [minimum total, band]
    bands: [
      [20, "severe"],
      [15, "moderately severe"],
      [10, "moderate"],
      [5, "mild"],
      [0, "minimal"],
    ] as [number, string][],
    max: 27,
  },
  gad7: {
    name: "GAD-7 (anxiety)",
    stem: "Over the last 2 weeks, how often have you been bothered by the following problems?",
    options: FREQUENCY,
    items: [
      "Feeling nervous, anxious, or on edge",
      "Not being able to stop or control worrying",
      "Worrying too much about different things",
      "Trouble relaxing",
      "Being so restless that it is hard to sit still",
      "Becoming easily annoyed or irritable",
      "Feeling afraid as if something awful might happen",
    ],
    bands: [
      [15, "severe"],
      [10, "moderate"],
      [5, "mild"],
      [0, "minimal"],
    ] as [number, string][],
    max: 21,
  },
} satisfies Record<InstrumentId, unknown>;

export interface Score {
  total: number;
  max: number;
  band: string;
  /** PHQ-9 item 9 answered above "Not at all": needs a safety conversation whatever the total. */
  selfHarmRisk: boolean;
}

export function scoreAssessment(instrument: InstrumentId, answers: number[]): Score {
  const def = INSTRUMENTS[instrument];
  if (answers.length !== def.items.length || answers.some((a) => !Number.isInteger(a) || a < 0 || a > 3))
    throw new RangeError(`${def.name} needs ${def.items.length} answers from 0 to 3`);
  const total = answers.reduce((s, a) => s + a, 0);
  return {
    total,
    max: def.max,
    band: def.bands.find(([min]) => total >= min)![1],
    selfHarmRisk: instrument === "phq9" && answers[8] > 0,
  };
}

/**
 * Questionnaire answers that count as diagnosis findings: "more than half the days" or worse on the matching item,
 * and any self-harm answer. Only ever adds "present"; a low answer is not treated as evidence of absence.
 */
export function findingsFromAssessment(instrument: InstrumentId, answers: number[]): Record<string, FindingState> {
  const map: [number, string][] =
    instrument === "phq9"
      ? [
          [0, "anhedonia"],
          [1, "low_mood"],
          [2, "sleep_disturbance"],
          [3, "fatigue"],
          [6, "poor_concentration"],
        ]
      : [
          [0, "anxiety_worry"],
          [1, "anxiety_worry"],
          [2, "anxiety_worry"],
        ];
  const out: Record<string, FindingState> = {};
  for (const [item, finding] of map) if (answers[item] >= 2) out[finding] = "present";
  if (instrument === "phq9" && answers[8] > 0) out.suicidal_ideation = "present";
  return out;
}

// Events vs mood -----------------------------------------------------------------

export interface EventMoodRow {
  category: EventCategory;
  events: number;
  /** Mean mood of check-ins in the days after events of this kind. */
  avgAfter: number;
  /** avgAfter minus the person's overall mean mood (negative = lower mood after). */
  delta: number;
}

const DAY_MS = 86_400_000;

export function moodAfterEvents(checkins: Checkin[], events: LifeEvent[], windowDays = 2): EventMoodRow[] {
  if (!checkins.length) return [];
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const baseline = mean(checkins.map((c) => c.mood));
  const rows: EventMoodRow[] = [];
  for (const category of EVENT_CATEGORIES) {
    const evs = events.filter((e) => e.category === category);
    const after = checkins.filter((c) => evs.some((e) => c.at >= e.at && c.at <= e.at + windowDays * DAY_MS)).map((c) => c.mood);
    if (after.length) rows.push({ category, events: evs.length, avgAfter: mean(after), delta: mean(after) - baseline });
  }
  return rows.sort((a, b) => a.delta - b.delta);
}

// Reminders ----------------------------------------------------------------------

export const REMIND_BEFORE_MS = 15 * 60_000;
const REMIND_AFTER_MS = 10 * 60_000;

/**
 * Daily items keep their local clock time, so they stay correct across daylight-saving changes
 * (adding fixed 24-hour days would drift by an hour).
 */
function dailyAt(a: Appointment, dayOffset: number, now: number): number {
  const set = new Date(a.at);
  const d = new Date(now);
  d.setDate(d.getDate() + dayOffset);
  d.setHours(set.getHours(), set.getMinutes(), 0, 0);
  return d.getTime();
}

/** The occurrence of a (possibly daily) appointment nearest to `now`. */
function occurrenceNear(a: Appointment, now: number): number {
  if (!a.daily || a.at >= now) return a.at;
  return [-1, 0, 1].map((o) => dailyAt(a, o, now)).reduce((best, t) => (Math.abs(t - now) < Math.abs(best - now) ? t : best));
}

/** When this appointment next happens at or after `now` (daily ones roll forward by local date). */
export function nextOccurrence(a: Appointment, now: number): number {
  if (!a.daily || a.at >= now) return a.at;
  const today = dailyAt(a, 0, now);
  return today >= now ? today : dailyAt(a, 1, now);
}

/** Appointments to remind about now: from 15 min before until 10 min after they start, soonest first. */
export function dueReminders(appointments: Appointment[], now: number) {
  return appointments
    .map((appointment) => ({ appointment, startsAt: occurrenceNear(appointment, now) }))
    .filter(({ startsAt }) => now >= startsAt - REMIND_BEFORE_MS && now <= startsAt + REMIND_AFTER_MS)
    .sort((a, b) => a.startsAt - b.startsAt);
}

export const newId = () => crypto.randomUUID();

/**
 * Text for a desktop notification. Notifications can show on a lock screen, so it says only that a reminder is
 * due and when: not the title, the note, the person, or even the kind ("therapy" is itself sensitive).
 */
export function reminderNotice(_a: Appointment, startsAt: number, now: number): { title: string; body: string } {
  const mins = Math.round((startsAt - now) / 60_000);
  const when = mins > 0 ? `in ${mins} min` : mins === 0 ? "now" : `started ${-mins} min ago`;
  return { title: "MediDx", body: `Reminder ${when}` };
}

/**
 * Which due reminders get a desktop notification: each one at most once, and only if it wasn't already seen in
 * the app. Every due id is marked as seen, whether notified or not.
 */
export function remindersToNotify(dueIds: string[], seen: Set<string>, pageHidden: boolean): string[] {
  const fresh = dueIds.filter((id) => !seen.has(id));
  fresh.forEach((id) => seen.add(id));
  return pageHidden ? fresh : [];
}

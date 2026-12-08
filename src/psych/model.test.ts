import { describe, expect, it, vi } from "vitest";
import { findingById } from "../kb";
import {
  DEFAULT_CRISIS_LINE,
  INSTRUMENTS,
  crisisLine,
  dueReminders,
  nextOccurrence,
  reminderNotice,
  remindersToNotify,
  safetyConcern,
  emptyPsychRecord,
  findingsFromAssessment,
  moodAfterEvents,
  normalizePsychRecord,
  scoreAssessment,
  type Appointment,
  type Checkin,
  type LifeEvent,
} from "./model";

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 1, 9);

describe("questionnaires", () => {
  it("PHQ-9 has 9 items and GAD-7 has 7, answered 0-3", () => {
    expect(INSTRUMENTS.phq9.items).toHaveLength(9);
    expect(INSTRUMENTS.gad7.items).toHaveLength(7);
    expect(INSTRUMENTS.phq9.options.map((o) => o.value)).toEqual([0, 1, 2, 3]);
  });

  it("scores PHQ-9 into the standard bands", () => {
    const band = (total: number) => {
      const answers = Array(9).fill(0);
      for (let i = 0; i < total; i++) answers[i % 8] += 1; // spread over items 1-8; item 9 stays 0
      return scoreAssessment("phq9", answers).band;
    };
    expect([band(4), band(5), band(10), band(15), band(20)]).toEqual(["minimal", "mild", "moderate", "moderately severe", "severe"]);
  });

  it("scores GAD-7 into the standard bands", () => {
    // Fill items with 3s from the front until the total is reached.
    const band = (total: number) => scoreAssessment("gad7", Array.from({ length: 7 }, (_, i) => Math.max(0, Math.min(3, total - i * 3)))).band;
    expect([band(0), band(5), band(10), band(15)]).toEqual(["minimal", "mild", "moderate", "severe"]);
  });

  it("flags any self-harm answer on PHQ-9 item 9, even with a low total", () => {
    const s = scoreAssessment("phq9", [0, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(s.total).toBe(1);
    expect(s.selfHarmRisk).toBe(true);
    expect(scoreAssessment("phq9", Array(9).fill(0)).selfHarmRisk).toBe(false);
  });

  it("rejects incomplete or out-of-range answers", () => {
    expect(() => scoreAssessment("gad7", [0, 1, 2])).toThrow();
    expect(() => scoreAssessment("gad7", [0, 1, 2, 3, 4, 0, 0])).toThrow();
  });

  it("maps strong answers onto diagnosis findings that exist in the knowledge base", () => {
    const f = findingsFromAssessment("phq9", [2, 3, 2, 0, 0, 0, 2, 0, 1]);
    expect(Object.keys(f).sort()).toEqual(["anhedonia", "low_mood", "poor_concentration", "sleep_disturbance", "suicidal_ideation"]);
    expect(findingsFromAssessment("gad7", [2, 0, 0, 0, 0, 0, 0])).toEqual({ anxiety_worry: "present" });
    for (const id of [...Object.keys(f), "anxiety_worry", "fatigue"]) expect(findingById[id], id).toBeDefined();
  });
});

describe("events vs mood", () => {
  it("compares mood in the days after each kind of event with the person's average", () => {
    const checkins: Checkin[] = [0, 1, 2, 3, 4, 5].map((d) => ({ id: `c${d}`, at: T0 + d * DAY, mood: d === 3 || d === 4 ? 2 : 7, anxiety: 3 }));
    const events: LifeEvent[] = [{ id: "e1", at: T0 + 3 * DAY - 1000, category: "conflict", title: "argument", intensity: 4 }];
    const [row] = moodAfterEvents(checkins, events);
    expect(row.category).toBe("conflict");
    expect(row.avgAfter).toBe(2);
    expect(row.delta).toBeCloseTo(2 - (7 * 4 + 2 * 2) / 6);
  });

  it("skips categories with no check-ins afterwards", () => {
    expect(moodAfterEvents([], [{ id: "e", at: T0, category: "loss", title: "x", intensity: 3 }])).toEqual([]);
  });
});

describe("reminders", () => {
  const appt = (minutesFromNow: number, extra: Partial<Appointment> = {}): Appointment => ({
    id: `a${minutesFromNow}`,
    at: T0 + minutesFromNow * 60_000,
    title: "Therapy",
    kind: "therapy",
    ...extra,
  });

  it("reminds from 15 minutes before until 10 minutes after the start, soonest first", () => {
    const due = dueReminders([appt(10), appt(30), appt(-5), appt(-20)], T0).map((d) => d.appointment.id);
    expect(due).toEqual(["a-5", "a10"]);
  });

  it("repeats daily items at the same time each day", () => {
    const med = appt(5 - 3 * 24 * 60, { kind: "medication", title: "Sertraline", daily: true }); // first set 3 days ago
    const [d] = dueReminders([med], T0);
    expect(d.appointment.id).toBe(med.id);
    expect(d.startsAt).toBe(T0 + 5 * 60_000);
  });
});

describe("desktop notification text", () => {
  it("says only when, never the kind, title or anything personal (it can show on a lock screen)", () => {
    const a: Appointment = { id: "x", at: T0, title: "Sertraline 50 mg for Jane", kind: "therapy", note: "anxiety" };
    const n = reminderNotice(a, T0 + 5 * 60_000, T0);
    expect(n.title).toBe("MediDx");
    expect(n.body).toBe("Reminder in 5 min");
    expect(JSON.stringify(n)).not.toMatch(/Sertraline|Jane|anxiety|therapy/);
    expect(reminderNotice(a, T0, T0).body).toBe("Reminder now");
  });

  it("each reminder is notified at most once, and not later if it was already seen on screen", () => {
    const seen = new Set<string>();
    expect(remindersToNotify(["a"], seen, false)).toEqual([]); // visible: shown in the app, not notified
    expect(remindersToNotify(["a", "b"], seen, true)).toEqual(["b"]); // hidden later: only the new one
    expect(remindersToNotify(["a", "b"], seen, true)).toEqual([]); // never twice
  });
});

describe("daily reminders across a daylight-saving change", () => {
  it("keeps the local clock time (08:00 stays 08:00 after spring-forward)", () => {
    vi.stubEnv("TZ", "America/New_York"); // Node re-reads TZ when it changes
    try {
      const set = new Date(2026, 0, 15, 8, 0).getTime(); // 08:00 local in January (EST)
      const now = new Date(2026, 3, 1, 7, 50).getTime(); // 07:50 local in April (EDT)
      const med: Appointment = { id: "m", at: set, title: "Sertraline", kind: "medication", daily: true };
      const [d] = dueReminders([med], now);
      expect(d?.startsAt).toBe(new Date(2026, 3, 1, 8, 0).getTime());
      expect(nextOccurrence(med, now)).toBe(new Date(2026, 3, 1, 8, 0).getTime());
      expect(nextOccurrence(med, new Date(2026, 3, 1, 9, 0).getTime())).toBe(new Date(2026, 3, 2, 8, 0).getTime());
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("safety", () => {
  const phq = (item9: number, daysAgo: number) => ({ id: `a${daysAgo}`, at: T0 - daysAgo * DAY, instrument: "phq9" as const, answers: [0, 0, 0, 0, 0, 0, 0, 0, item9] });

  it("a later negative PHQ-9 does not hide a self-harm answer from the last 14 days", () => {
    const r = { ...emptyPsychRecord(), assessments: [phq(1, 3), phq(0, 1)] };
    expect(safetyConcern(r, T0)).toBe("self-harm");
    expect(safetyConcern({ ...r, assessments: [phq(1, 20), phq(0, 1)] }, T0)).toBeNull();
  });

  it("flags a very low mood in the last 3 days", () => {
    const r = { ...emptyPsychRecord(), checkins: [{ id: "c", at: T0 - DAY, mood: 2, anxiety: 5 }] };
    expect(safetyConcern(r, T0)).toBe("low-mood");
  });

  it("never shows a blank crisis line", () => {
    expect(crisisLine({ ...emptyPsychRecord().safetyPlan, crisisLine: "  " })).toBe(DEFAULT_CRISIS_LINE);
    expect(crisisLine({ ...emptyPsychRecord().safetyPlan, crisisLine: "Samaritans 116 123" })).toBe("Samaritans 116 123");
  });
});

describe("stored record", () => {
  it("drops malformed assessments and check-ins instead of crashing", () => {
    const r = normalizePsychRecord({
      assessments: [
        { id: "ok", at: T0, instrument: "gad7", answers: [0, 0, 0, 0, 0, 0, 0] },
        { id: "short", at: T0, instrument: "phq9", answers: [1] },
        { id: "unknown", at: T0, instrument: "xyz", answers: [] },
      ],
      checkins: [{ id: "c", at: T0, mood: 5, anxiety: 5 }, { id: "bad", at: "yesterday", mood: 99 }],
    });
    expect(r.assessments.map((a) => a.id)).toEqual(["ok"]);
    expect(r.checkins.map((c) => c.id)).toEqual(["c"]);
  });

  it("fills missing parts so older or partial records still load", () => {
    const r = normalizePsychRecord({ checkins: [{ id: "c", at: T0, mood: 5, anxiety: 5 }] });
    expect(r.checkins).toHaveLength(1);
    expect(r.events).toEqual([]);
    expect(r.safetyPlan).toEqual(emptyPsychRecord().safetyPlan);
    expect(normalizePsychRecord(undefined)).toEqual(emptyPsychRecord());
  });
});

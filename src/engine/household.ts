import { findingFit } from "./score";
import type { Alert, Analysis, Analyzer, HouseholdAdjustment, Patient, Severity, SharedCause } from "./types";

/**
 * How strongly one member's picture informs another's, by kind of shared cause.
 * rho: correlation between members; cap: limit on the combined household likelihood ratio.
 */
const SHARING: Record<SharedCause, { rho: number; cap: number }> = {
  environmental: { rho: 0.9, cap: 30 },
  foodborne: { rho: 0.6, cap: 15 },
  contagious: { rho: 0.15, cap: 5 },
};
/** Range a single member's symptom likelihood ratio is clamped to. */
const MEMBER_LR_RANGE: [number, number] = [0.2, 50];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface HouseholdSignal {
  conditionId: string;
  conditionName: string;
  shared: SharedCause;
  severity: Severity;
  members: { patientId: string; name: string; probability: number; symptomLR: number }[];
  /** Members with probability >= 15%. */
  affected: number;
  /** Sum of member probabilities. */
  expected: number;
}

export interface HouseholdResult {
  analyses: Record<string, Analysis>;
  signals: HouseholdSignal[];
  alerts: Alert[];
}

/** Re-analyses each member with evidence from the others for conditions that can share a cause. */
export function analyzeHousehold(analyzer: Analyzer, members: Patient[]): HouseholdResult {
  const solo = Object.fromEntries(members.map((m) => [m.id, analyzer.analyze(m)]));
  const sharedConditions = analyzer.kb.conditions.filter((c) => c.shared);

  // Each member's own symptom-fit likelihood ratio for every shareable condition.
  const memberLR: Record<string, Record<string, number>> = {};
  for (const m of members) {
    memberLR[m.id] = {};
    const byId = Object.fromEntries(solo[m.id].results.map((r) => [r.condition.id, r]));
    const hasEvidence = Object.keys(solo[m.id].evidence).length > 0;
    for (const c of sharedConditions) {
      const r = byId[c.id];
      memberLR[m.id][c.id] = r && hasEvidence ? clamp(Math.exp(findingFit(r)), ...MEMBER_LR_RANGE) : 1;
    }
  }

  const analyses: Record<string, Analysis> = {};
  for (const m of members) {
    const adjust: Record<string, HouseholdAdjustment> = {};
    for (const c of sharedConditions) {
      const { rho, cap } = SHARING[c.shared!];
      let lr = 1;
      let matching = 0;
      let without = 0;
      for (const other of members) {
        if (other.id === m.id) continue;
        const x = memberLR[other.id][c.id];
        lr *= rho * x + (1 - rho);
        if (x >= 3) matching++;
        else if (x <= 0.5) without++;
      }
      lr = clamp(lr, 1 / cap, cap);
      if (Math.abs(Math.log(lr)) < 0.01) continue;
      const parts: string[] = [];
      if (matching) parts.push(`${matching} other member${matching > 1 ? "s" : ""} with a matching picture`);
      if (without) parts.push(`${without} member${without > 1 ? "s" : ""} without it`);
      adjust[c.id] = { lr, note: `Household (${c.shared}): ${parts.join(", ") || "shared evidence"}` };
    }
    analyses[m.id] = analyzer.analyze(m, { householdLR: adjust });
  }

  const signals: HouseholdSignal[] = [];
  for (const c of sharedConditions) {
    const rows = members.map((m) => ({
      patientId: m.id,
      name: m.name,
      probability: analyses[m.id].results.find((r) => r.condition.id === c.id)?.probability ?? 0,
      symptomLR: memberLR[m.id][c.id],
    }));
    const affected = rows.filter((r) => r.probability >= 0.15).length;
    const expected = rows.reduce((s, r) => s + r.probability, 0);
    if (affected >= 2 || (affected >= 1 && expected >= 0.5))
      signals.push({ conditionId: c.id, conditionName: c.name, shared: c.shared!, severity: c.severity, members: rows, affected, expected });
  }
  const sevOrder: Record<Severity, number> = { emergent: 0, urgent: 1, routine: 2 };
  signals.sort((a, b) => sevOrder[a.severity] - sevOrder[b.severity] || b.expected - a.expected);

  // Pattern alerts that don't depend on any single condition scoring high.
  const alerts: Alert[] = [];
  const has = (m: Patient, id: string) => analyses[m.id].evidence[id]?.state === "present";
  const coLike = members.filter((m) => ["headache", "dizziness", "nausea", "confusion"].filter((f) => has(m, f)).length >= 2);
  if (coLike.length >= 2)
    alerts.push({
      id: "household_co",
      level: "emergency",
      title: `${coLike.length} people in the same home with headache/dizziness/nausea`,
      advice:
        "Consider carbon monoxide: get everyone (and pets) outside into fresh air and call emergency services, especially if symptoms improve away from home or a fuel-burning appliance is in use.",
      because: coLike.map((m) => m.name),
    });
  const gi = members.filter((m) => has(m, "diarrhea") || has(m, "vomiting"));
  if (gi.length >= 2)
    alerts.push({
      id: "household_gi",
      level: "caution",
      title: `${gi.length} people with vomiting/diarrhoea`,
      advice:
        "Likely shared infection or food source: hand hygiene, isolate the bathroom if possible, keep everyone hydrated, and consider reporting to public health if a shared meal is suspected.",
      because: gi.map((m) => m.name),
    });

  return { analyses, signals, alerts };
}

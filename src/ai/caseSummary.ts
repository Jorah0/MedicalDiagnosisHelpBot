import type { Analysis, EvidenceMap, Patient } from "../engine/types";
import { findingById, historyById } from "../kb";
import type { AiOpinion, CaseSummary } from "./schema";
import { ALERT_TITLES } from "./vocab";

const DIFFERENTIAL_SHOWN = 8;

/**
 * The de-identified case sent for an AI second opinion. Built field by field from clinical data only:
 * never the name, notes, record id or household.
 */
export function buildCaseSummary(patient: Patient, analysis: Analysis): CaseSummary {
  // Only knowledge-base entries are sent; anything else (e.g. from an edited import) is dropped, never passed as text.
  const byState = (state: "present" | "absent") =>
    Object.entries(analysis.evidence)
      .filter(([id, e]) => e.state === state && findingById[id])
      .map(([id]) => findingById[id].label);
  const v = patient.vitals ?? {};
  return {
    age: patient.age,
    sex: patient.sex,
    onsetDays: patient.onsetDays,
    present: byState("present"),
    absent: byState("absent"),
    history: analysis.factors.filter((h) => historyById[h]).map((h) => historyById[h].label),
    vitals: { tempC: v.tempC, heartRate: v.heartRate, respRate: v.respRate, spo2: v.spo2, systolic: v.systolic, diastolic: v.diastolic, glucose: v.glucose },
    differential: analysis.results.slice(0, DIFFERENTIAL_SHOWN).map((r) => ({ name: r.condition.name, probability: r.probability })),
    otherProbability: analysis.otherProbability,
    alerts: analysis.alerts.map((a) => a.id).filter((id) => id in ALERT_TITLES),
  };
}

/** AI-suggested findings that are still unanswered, once each. */
export function usableSuggestions(opinion: AiOpinion, evidence: EvidenceMap) {
  const seen = new Set<string>();
  return opinion.suggestedFindings.filter((s) => {
    if (evidence[s.findingId] || !findingById[s.findingId] || seen.has(s.findingId)) return false;
    seen.add(s.findingId);
    return true;
  });
}

/** When the knowledge base explains the case poorly, the AI opinion is worth asking for. */
export const poorlyExplained = (a: Analysis) => a.otherProbability >= 0.15 || (a.results[0]?.probability ?? 0) < 0.5;

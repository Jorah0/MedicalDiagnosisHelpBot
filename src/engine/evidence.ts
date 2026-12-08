import type { EvidenceMap, EvidenceSource, Explanation, Finding, HistoryItem, Patient, Sex } from "./types";

/** Cut-offs that turn vital signs into findings. Glucose in mg/dL. */
export const VITAL_THRESHOLDS = {
  feverC: 38,
  hypothermiaC: 36,
  tachycardia: 100,
  tachypnea: 20,
  hypoxiaSpo2: 94,
  hypotensionSys: 90,
  severeHtnSys: 180,
  severeHtnDia: 120,
  hyperglycemia: 250,
  hypoglycemia: 70,
} as const;

export const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Whether a finding can apply to someone of this sex (unknown sex: everything applies). */
export const findingApplies = (f: Finding, sex?: Sex) => !f.sex || !sex || f.sex === sex;

/** Findings implied by measured vitals and time since onset. Measured normals count as "absent". */
export function deriveEvidence(p: Patient): EvidenceMap {
  const out: EvidenceMap = {};
  const v = p.vitals ?? {};
  const T = VITAL_THRESHOLDS;
  const set = (id: string, present: boolean, source: EvidenceSource = "vitals") => {
    out[id] = { state: present ? "present" : "absent", source };
  };
  if (isNum(v.tempC)) {
    set("fever", v.tempC >= T.feverC);
    set("hypothermia", v.tempC < T.hypothermiaC);
  }
  if (isNum(v.heartRate)) set("tachycardia", v.heartRate > T.tachycardia);
  if (isNum(v.respRate)) set("tachypnea", v.respRate > T.tachypnea);
  if (isNum(v.spo2)) set("hypoxia", v.spo2 < T.hypoxiaSpo2);
  if (isNum(v.systolic)) {
    set("hypotension", v.systolic < T.hypotensionSys);
    set("severe_hypertension", v.systolic >= T.severeHtnSys || (isNum(v.diastolic) && v.diastolic >= T.severeHtnDia));
  } else if (isNum(v.diastolic)) {
    set("severe_hypertension", v.diastolic >= T.severeHtnDia);
  }
  if (isNum(v.glucose)) {
    set("hyperglycemia", v.glucose >= T.hyperglycemia);
    set("hypoglycemia_measured", v.glucose < T.hypoglycemia);
  }
  if (isNum(p.onsetDays)) {
    const d = p.onsetDays;
    set("duration_acute", d < 7, "onset");
    set("duration_subacute", d >= 7 && d <= 21, "onset");
    set("duration_chronic", d > 21, "onset");
  }
  return out;
}

/** Derived evidence, overridden by anything the user reported explicitly. */
export function collectEvidence(p: Patient): EvidenceMap {
  const out = deriveEvidence(p);
  for (const [id, state] of Object.entries(p.findings ?? {}))
    if (state === "present" || state === "absent") out[id] = { state, source: "reported" };
  return out;
}

/** History ids plus everything they imply, transitively (e.g. transplant drug -> immunosuppressed). */
export function expandHistory(ids: string[], byId: Record<string, HistoryItem>): Set<string> {
  const seen = new Set<string>();
  const stack = [...ids];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(byId[id]?.implies ?? []));
  }
  return seen;
}

/** For each present finding, the strongest known history item that can account for it. */
export function findExplanations(
  evidence: EvidenceMap,
  factors: Set<string>,
  byId: Record<string, HistoryItem>,
): Map<string, Explanation> {
  const out = new Map<string, Explanation>();
  for (const historyId of factors)
    for (const [findingId, strength] of Object.entries(byId[historyId]?.explains ?? {})) {
      if (evidence[findingId]?.state !== "present") continue;
      const prev = out.get(findingId);
      if (!prev || strength > prev.strength) out.set(findingId, { findingId, historyId, strength });
    }
  return out;
}

/** finding id -> history id that makes its absence unreliable. */
export function findMasks(factors: Set<string>, byId: Record<string, HistoryItem>): Map<string, string> {
  const out = new Map<string, string>();
  for (const historyId of factors) for (const f of byId[historyId]?.masks ?? []) out.set(f, historyId);
  return out;
}

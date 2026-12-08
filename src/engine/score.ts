import type {
  Condition,
  ConditionResult,
  Contribution,
  ContributionKind,
  EvidenceMap,
  Explanation,
  Finding,
  FindingState,
  HistoryItem,
  HouseholdAdjustment,
  Patient,
} from "./types";

/** Likelihood ratios are clamped to this range so no single finding dominates. */
const LR_FLOOR = 0.04;
const LR_CAP = 25;
/** Weight of the 1st, 2nd, 3rd… finding in a correlated group (e.g. cough + productive cough). */
const CORRELATED_WEIGHTS = [1, 0.6, 0.45, 0.35, 0.3];
/** Weight of stacked risk factors, strongest first. */
const RISK_STACK_WEIGHTS = [1, 0.75, 0.6, 0.5, 0.4];
/** Global tempering of finding evidence (naive Bayes over-counts). */
const EVIDENCE_TEMPER = 0.75;

/** Penalty multiplier for a present finding the condition doesn't list: commoner findings are penalised less. */
const unexpectedFindingLR = (baseRate: number) => Math.min(0.85, Math.max(0.25, 0.25 + baseRate));

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const clampP = (p: number) => clamp(p, 0.001, 0.999);

/** LR+ and LR− of a finding for a condition, versus the general population of presentations. */
export function likelihoodRatios(pGivenCondition: number, baseRate: number) {
  const p = clampP(pGivenCondition);
  const b = clampP(baseRate);
  return { positive: clamp(p / b, LR_FLOOR, LR_CAP), negative: clamp((1 - p) / (1 - b), LR_FLOOR, LR_CAP) };
}

/** True when the history item is itself a reason to suspect the condition, so it must not "explain away" findings. */
function historyPointsTo(c: Condition, historyId: string) {
  return c.historyId === historyId || (c.requires?.anyOf.includes(historyId) ?? false) || (c.riskFactors?.[historyId] ?? 1) >= 2;
}

export interface ScoreContext {
  patient: Patient;
  evidence: EvidenceMap;
  /** Expanded history ids. */
  factors: Set<string>;
  explanations: Map<string, Explanation>;
  masked: Map<string, string>;
  findingById: Record<string, Finding>;
  historyById: Record<string, HistoryItem>;
  household?: Record<string, HouseholdAdjustment>;
}

interface Scored {
  fid: string;
  state: FindingState;
  log: number;
  note?: string;
}

export function scoreCondition(c: Condition, ctx: ScoreContext): ConditionResult {
  const { patient, evidence, factors, findingById, historyById } = ctx;
  const label = (id: string) => historyById[id]?.label ?? id;
  const contributions: Contribution[] = [];
  let excluded = false;
  const prior = clampP(c.prior);
  let score = Math.log(prior);
  contributions.push({ kind: "prior", label: `Baseline (${fmtShare(prior)} of presentations)`, log: score });
  const add = (kind: ContributionKind, text: string, log: number, note?: string) => {
    contributions.push({ kind, label: text, log, note });
    score += log;
  };

  if (patient.age !== undefined && c.ageBands) {
    const band = c.ageBands.find((b) => patient.age! >= b.min && patient.age! < b.max);
    if (band?.mult === 0) excluded = true;
    else if (band && band.mult !== 1) add("age", `Age ${patient.age} (×${fmtMult(band.mult)})`, Math.log(band.mult));
  }

  if (patient.sex && c.sex?.[patient.sex] !== undefined) {
    const m = c.sex[patient.sex]!;
    if (m === 0) excluded = true;
    else if (m !== 1) add("sex", `${capitalize(patient.sex)} (×${fmtMult(m)})`, Math.log(m));
  }

  if (c.requires) {
    const met = c.requires.anyOf.filter((h) => factors.has(h));
    if (met.length) add("requirement", `Has ${met.map(label).join(", ")}`, 0, "prerequisite met");
    else if (c.requires.otherwise === 0) excluded = true;
    else
      add(
        "requirement",
        `No known ${c.requires.anyOf.map(label).join(" or ")}`,
        Math.log(c.requires.otherwise),
        "would usually be a first presentation",
      );
  }

  Object.entries(c.riskFactors ?? {})
    .filter(([h]) => factors.has(h))
    .map(([h, rr]) => ({ h, log: Math.log(rr) }))
    .sort((a, b) => Math.abs(b.log) - Math.abs(a.log))
    .forEach(({ h, log }, i) => {
      const w = RISK_STACK_WEIGHTS[Math.min(i, RISK_STACK_WEIGHTS.length - 1)];
      add("risk", `${label(h)} (RR ×${fmtMult(Math.exp(log))})`, log * w, w < 1 ? `stacked risk counted at ${Math.round(w * 100)}%` : undefined);
    });

  const hh = ctx.household?.[c.id];
  if (hh && c.shared && hh.lr !== 1) add("household", hh.note, Math.log(hh.lr));

  // Score findings, collected by correlation group.
  const groups = new Map<string, Scored[]>();
  const push = (key: string, s: Scored) => {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(s);
  };
  for (const [fid, ev] of Object.entries(evidence)) {
    const f = findingById[fid];
    if (!f) continue;
    const p = c.findings[fid];

    if (p === undefined) {
      // A present finding this condition doesn't explain counts mildly against it.
      if (ev.state !== "present" || f.group === "duration") continue;
      let log = Math.log(unexpectedFindingLR(f.baseRate));
      let note = "not typically part of this condition";
      const ex = ctx.explanations.get(fid);
      if (ex) {
        log *= 1 - ex.strength;
        note += `; partly accounted for by ${label(ex.historyId)}`;
      }
      push(f.group ?? fid, { fid, state: ev.state, log, note });
      continue;
    }

    const lr = likelihoodRatios(p, f.baseRate);
    let log: number;
    let note: string | undefined;
    if (ev.state === "present") {
      log = Math.log(lr.positive);
      const ex = ctx.explanations.get(fid);
      // Known history can explain a finding away for routine causes — never for emergencies.
      if (ex && log > 0 && c.severity !== "emergent" && !historyPointsTo(c, ex.historyId)) {
        log *= 1 - ex.strength;
        note = `partly explained by ${label(ex.historyId)} (−${Math.round(ex.strength * 100)}%)`;
      }
    } else {
      const masker = ctx.masked.get(fid);
      if (masker) {
        contributions.push({
          kind: "finding",
          label: `No ${lowerFirst(f.label)}`,
          log: 0,
          findingId: fid,
          state: "absent",
          note: `ignored — may be masked by ${label(masker)}`,
        });
        continue;
      }
      log = Math.log(lr.negative);
    }
    push(f.group ?? fid, { fid, state: ev.state, log, note });
  }

  const findingLines: Contribution[] = [];
  for (const items of groups.values()) {
    items.sort((a, b) => Math.abs(b.log) - Math.abs(a.log));
    items.forEach((s, i) => {
      const corr = CORRELATED_WEIGHTS[Math.min(i, CORRELATED_WEIGHTS.length - 1)];
      const f = findingById[s.fid];
      const notes = [s.note, i > 0 ? `correlated finding counted at ${Math.round(corr * 100)}%` : undefined].filter(Boolean);
      findingLines.push({
        kind: "finding",
        label: s.state === "present" ? f.label : `No ${lowerFirst(f.label)}`,
        log: s.log * corr * EVIDENCE_TEMPER,
        findingId: s.fid,
        state: s.state,
        note: notes.length ? notes.join("; ") : undefined,
      });
    });
  }
  findingLines.sort((a, b) => Math.abs(b.log) - Math.abs(a.log));
  for (const line of findingLines) {
    contributions.push(line);
    score += line.log;
  }

  // Coverage: how much of the condition's discriminating power has been asked about.
  let total = 0;
  let assessed = 0;
  for (const [fid, p] of Object.entries(c.findings)) {
    const f = findingById[fid];
    if (!f) continue;
    const lr = likelihoodRatios(p, f.baseRate);
    const weight = Math.abs(Math.log(lr.positive)) + Math.abs(Math.log(lr.negative));
    total += weight;
    if (evidence[fid]) assessed += weight;
  }

  return {
    condition: c,
    probability: 0,
    logScore: excluded ? -Infinity : score,
    coverage: total > 0 ? assessed / total : 0,
    contributions,
    known: !!c.historyId && factors.has(c.historyId),
    excluded,
    supporting: findingLines.filter((l) => l.log > 0.05).map((l) => l.findingId!),
    opposing: findingLines
      .filter((l) => l.log < -0.05)
      .sort((a, b) => a.log - b.log)
      .map((l) => l.findingId!),
  };
}

/** Sum of the finding contributions only — how well the symptoms themselves fit. */
export const findingFit = (r: ConditionResult) =>
  r.contributions.filter((c) => c.kind === "finding").reduce((s, c) => s + c.log, 0);

function fmtShare(p: number) {
  const pct = p * 100;
  return pct >= 1 ? `${pct.toFixed(0)}%` : `${pct.toFixed(2)}%`;
}
function fmtMult(m: number) {
  return m >= 10 ? m.toFixed(0) : m.toFixed(m < 1 ? 2 : 1).replace(/\.0$/, "");
}
const capitalize = (s: string) => s[0].toUpperCase() + s.slice(1);
const lowerFirst = (s: string) => s[0].toLowerCase() + s.slice(1);

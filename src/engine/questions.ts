import { findingApplies } from "./evidence";
import { findingFit, likelihoodRatios } from "./score";
import type { ConditionResult, EvidenceMap, Finding, Question, Severity, Sex } from "./types";

/** Extra value for questions that move dangerous conditions. */
const SEVERITY_BONUS: Record<Severity, number> = { routine: 0, urgent: 0.6, emergent: 1.5 };

const plogp = (p: number) => (p > 0 ? p * Math.log2(p) : 0);
const entropy = (ps: number[]) => -ps.reduce((s, p) => s + plogp(p), 0);
const binaryEntropy = (p: number) => entropy([p, 1 - p]);

/**
 * Unanswered findings ranked by expected information gain over the whole differential
 * (plus a severity-weighted bonus for clarifying individual dangerous conditions).
 */
export function rankQuestions(
  results: ConditionResult[],
  evidence: EvidenceMap,
  findingById: Record<string, Finding>,
  opts: { max?: number; consider?: number; sex?: Sex } = {},
): Question[] {
  const top = results.filter((r) => r.probability > 0.002).slice(0, opts.consider ?? 15);
  if (!top.length) return [];
  const other = Math.max(0, 1 - top.reduce((s, r) => s + r.probability, 0));

  const candidates = new Set<string>();
  for (const r of top)
    for (const fid of Object.keys(r.condition.findings)) {
      const f = findingById[fid];
      if (f && !evidence[fid] && f.group !== "duration" && findingApplies(f, opts.sex)) candidates.add(fid);
    }

  const h0 = entropy([...top.map((r) => r.probability), other]);
  const out: Question[] = [];
  for (const fid of candidates) {
    const f = findingById[fid];
    const pYes = top
      .map((r) => {
        const p = r.condition.findings[fid];
        return p === undefined ? f.baseRate : f.baseRate * likelihoodRatios(p, f.baseRate).positive;
      })
      .map((p) => Math.min(0.99, p));
    const pAnswerYes = top.reduce((s, r, i) => s + r.probability * pYes[i], 0) + other * f.baseRate;
    if (pAnswerYes <= 0 || pAnswerYes >= 1) continue;

    const postYes = top.map((r, i) => (r.probability * pYes[i]) / pAnswerYes);
    const postNo = top.map((r, i) => (r.probability * (1 - pYes[i])) / (1 - pAnswerYes));
    const otherYes = (other * f.baseRate) / pAnswerYes;
    const otherNo = (other * (1 - f.baseRate)) / (1 - pAnswerYes);
    const gain = h0 - (pAnswerYes * entropy([...postYes, otherYes]) + (1 - pAnswerYes) * entropy([...postNo, otherNo]));

    let bonus = 0;
    const movers: { name: string; g: number }[] = [];
    top.forEach((r, i) => {
      const g = binaryEntropy(r.probability) - (pAnswerYes * binaryEntropy(postYes[i]) + (1 - pAnswerYes) * binaryEntropy(postNo[i]));
      if (g <= 0) return;
      bonus += g * SEVERITY_BONUS[r.condition.severity];
      movers.push({ name: r.condition.name, g: g * (1 + SEVERITY_BONUS[r.condition.severity]) });
    });

    const value = gain + bonus;
    if (value <= 0.002) continue;
    movers.sort((a, b) => b.g - a.g);
    out.push({
      findingId: fid,
      question: f.question ?? `${f.label}?`,
      value,
      affects: movers.slice(0, 3).map((m) => m.name),
      measurement: !!f.derived,
    });
  }
  return out.sort((a, b) => b.value - a.value).slice(0, opts.max ?? 8);
}

/**
 * Targeted questions to rule emergencies in or out: strongly discriminating findings of emergent
 * conditions, weighted by how well the present symptoms already fit each one.
 */
export function redFlagScreen(
  results: ConditionResult[],
  evidence: EvidenceMap,
  findingById: Record<string, Finding>,
  opts: { max?: number; minLR?: number } = {},
): Question[] {
  const minLR = opts.minLR ?? 5;
  const relevant = results
    .filter((r) => r.condition.severity === "emergent")
    .map((r) => ({ r, fit: findingFit(r) }))
    .filter((x) => x.fit > 0.6);

  const byFinding = new Map<string, { score: number; conds: { name: string; s: number }[] }>();
  for (const { r, fit } of relevant)
    for (const [fid, p] of Object.entries(r.condition.findings)) {
      const f = findingById[fid];
      // Not filtered by sex: this is the safety net, and a recorded sex can be wrong or not match anatomy.
      if (!f || evidence[fid] || f.group === "duration") continue;
      const lr = likelihoodRatios(p, f.baseRate).positive;
      if (lr < minLR) continue;
      const s = fit * Math.log(lr);
      const entry = byFinding.get(fid) ?? { score: 0, conds: [] };
      entry.score += s;
      entry.conds.push({ name: r.condition.name, s });
      byFinding.set(fid, entry);
    }

  return [...byFinding.entries()]
    .map(([fid, e]) => ({
      findingId: fid,
      question: findingById[fid].question ?? findingById[fid].label,
      value: Math.max(...e.conds.map((c) => c.s)) * 0.75 + e.score * 0.25,
      affects: e.conds
        .sort((a, b) => b.s - a.s)
        .slice(0, 3)
        .map((c) => c.name),
      measurement: !!findingById[fid].derived,
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, opts.max ?? 6);
}

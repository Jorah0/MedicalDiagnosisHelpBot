import { collectEvidence, expandHistory, findExplanations, findMasks } from "./evidence";
import { rankQuestions, redFlagScreen } from "./questions";
import { scoreCondition, type ScoreContext } from "./score";
import type { Alert, AlertLevel, AnalyzeOptions, Analysis, Analyzer, KnowledgeBase, Patient } from "./types";

/** Prior weight of "something not in the knowledge base"; keeps the differential honest. */
const OTHER_PRIOR = 0.2;
/** Emergent conditions at or above this probability raise a "don't miss" alert. */
const DONT_MISS_MIN = 0.05;

const LEVEL_ORDER: Record<AlertLevel, number> = { emergency: 0, urgent: 1, caution: 2 };

export function createAnalyzer(kb: KnowledgeBase): Analyzer {
  const findingById = Object.fromEntries(kb.findings.map((f) => [f.id, f]));
  const historyById = Object.fromEntries(kb.history.map((h) => [h.id, h]));
  const findingLabel = (id: string) => findingById[id]?.label ?? id;

  function analyze(patient: Patient, opts: AnalyzeOptions = {}): Analysis {
    const evidence = collectEvidence(patient);
    const factors = expandHistory(patient.history ?? [], historyById);
    const explanations = findExplanations(evidence, factors, historyById);
    const ctx: ScoreContext = {
      patient,
      evidence,
      factors,
      explanations,
      masked: findMasks(factors, historyById),
      findingById,
      historyById,
      household: opts.householdLR,
    };

    // Normalise across all conditions plus "other" so the differential sums to 100%.
    let results = kb.conditions.map((c) => scoreCondition(c, ctx)).filter((r) => !r.excluded);
    const otherLog = Math.log(OTHER_PRIOR);
    const maxLog = Math.max(otherLog, ...results.map((r) => r.logScore));
    let total = Math.exp(otherLog - maxLog);
    for (const r of results) total += Math.exp(r.logScore - maxLog);
    for (const r of results) r.probability = Math.exp(r.logScore - maxLog) / total;
    const otherProbability = Math.exp(otherLog - maxLog) / total;
    results.sort((a, b) => b.probability - a.probability);
    if (opts.limit) results = results.slice(0, opts.limit);

    // Rule-based red flags fire regardless of the probabilities.
    const has = (id: string) => evidence[id]?.state === "present";
    const alerts: Alert[] = [];
    for (const rule of kb.redFlags) {
      const because = rule.test({ patient, evidence, factors, has });
      if (because)
        alerts.push({ id: rule.id, level: rule.level, title: rule.title, advice: rule.advice, because: because.map(findingLabel) });
    }

    // "Don't miss": dangerous conditions with a non-trivial probability.
    for (const r of results) {
      if (r.condition.severity !== "emergent" || r.probability < DONT_MISS_MIN) continue;
      const notable = r.probability >= 0.25;
      const pct = r.probability >= 0.995 ? ">99%" : `${Math.round(r.probability * 100)}%`;
      alerts.push({
        id: `dontmiss_${r.condition.id}`,
        level: r.probability >= 0.5 ? "emergency" : notable ? "urgent" : "caution",
        title: `${notable ? "Consider" : "Cannot exclude"} ${r.condition.name} (${pct})`,
        advice: r.condition.nextSteps[0] ?? "Seek medical assessment.",
        because: r.supporting.slice(0, 4).map(findingLabel),
      });
    }
    alerts.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);

    return {
      patientId: patient.id,
      results,
      otherProbability,
      alerts,
      questions: rankQuestions(results, evidence, findingById, { sex: patient.sex }),
      screening: redFlagScreen(results, evidence, findingById),
      evidence,
      explanations: [...explanations.values()],
      factors: [...factors],
    };
  }

  return { kb, analyze };
}

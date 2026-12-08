import { likelihoodRatios } from "./score";
import type { ConditionResult, Finding } from "./types";

/** Minimum LR+ for a finding to tie a condition to a body area. */
const MIN_LR = 2;

export interface LinkedCondition {
  result: ConditionResult;
  /** Area findings that point to this condition. */
  via: string[];
}

/**
 * Conditions tied to a set of findings (a body area): a condition qualifies when at least one of the
 * findings is at least twice as common with it as in general. Keeps the differential's probability order.
 */
export function linkedConditions(results: ConditionResult[], findingIds: string[], findingById: Record<string, Finding>): LinkedCondition[] {
  const out: LinkedCondition[] = [];
  for (const result of results) {
    const via = findingIds.filter((id) => {
      const p = result.condition.findings[id];
      const f = findingById[id];
      return p !== undefined && f && likelihoodRatios(p, f.baseRate).positive >= MIN_LR;
    });
    if (via.length) out.push({ result, via });
  }
  return out;
}

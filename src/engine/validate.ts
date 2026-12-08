import type { KnowledgeBase } from "./types";

/** Returns a list of problems (empty = valid): broken cross-references and out-of-range numbers. */
export function validateKnowledgeBase(kb: KnowledgeBase): string[] {
  const errors: string[] = [];
  const findingIds = new Set(kb.findings.map((f) => f.id));
  const historyIds = new Set(kb.history.map((h) => h.id));
  const isProb = (p: number) => Number.isFinite(p) && p > 0 && p < 1;
  const isFraction = (p: number) => Number.isFinite(p) && p >= 0 && p <= 1;

  const dupes = (kind: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) errors.push(`duplicate ${kind} id "${id}"`);
      seen.add(id);
    }
  };
  dupes("finding", kb.findings.map((f) => f.id));
  dupes("condition", kb.conditions.map((c) => c.id));
  dupes("history", kb.history.map((h) => h.id));
  dupes("red-flag", kb.redFlags.map((r) => r.id));

  for (const f of kb.findings) if (!isProb(f.baseRate)) errors.push(`finding ${f.id}: baseRate ${f.baseRate} not in (0,1)`);

  for (const c of kb.conditions) {
    const at = `condition ${c.id}`;
    if (!isProb(c.prior)) errors.push(`${at}: prior ${c.prior} not in (0,1)`);
    if (!Object.keys(c.findings).length) errors.push(`${at}: no findings`);
    for (const [fid, p] of Object.entries(c.findings)) {
      if (!findingIds.has(fid)) errors.push(`${at}: unknown finding "${fid}"`);
      if (!isFraction(p)) errors.push(`${at}: P(${fid}) = ${p} not in [0,1]`);
    }
    for (const [hid, rr] of Object.entries(c.riskFactors ?? {})) {
      if (!historyIds.has(hid)) errors.push(`${at}: unknown risk factor "${hid}"`);
      if (!(rr > 0)) errors.push(`${at}: risk ${hid} = ${rr} must be > 0`);
    }
    for (const hid of c.requires?.anyOf ?? []) if (!historyIds.has(hid)) errors.push(`${at}: requires unknown history "${hid}"`);
    if (c.requires && !(c.requires.otherwise >= 0 && c.requires.otherwise <= 1))
      errors.push(`${at}: requires.otherwise must be in [0,1]`);
    if (c.historyId && !historyIds.has(c.historyId)) errors.push(`${at}: unknown historyId "${c.historyId}"`);
    for (const b of c.ageBands ?? []) if (!(b.min < b.max) || b.mult < 0) errors.push(`${at}: bad age band ${JSON.stringify(b)}`);
    for (const [sex, m] of Object.entries(c.sex ?? {}))
      if (!["female", "male"].includes(sex) || !(m! >= 0)) errors.push(`${at}: bad sex modifier ${sex}=${m}`);
    if (!c.nextSteps.length) errors.push(`${at}: no next steps`);
  }

  for (const h of kb.history) {
    const at = `history ${h.id}`;
    for (const [fid, s] of Object.entries(h.explains ?? {})) {
      if (!findingIds.has(fid)) errors.push(`${at}: explains unknown finding "${fid}"`);
      if (!isFraction(s)) errors.push(`${at}: explains ${fid} strength ${s} not in [0,1]`);
    }
    for (const fid of h.masks ?? []) if (!findingIds.has(fid)) errors.push(`${at}: masks unknown finding "${fid}"`);
    for (const hid of h.implies ?? []) if (!historyIds.has(hid)) errors.push(`${at}: implies unknown history "${hid}"`);
  }
  return errors;
}

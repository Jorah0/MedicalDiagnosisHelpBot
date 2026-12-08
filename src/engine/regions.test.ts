import { describe, expect, it } from "vitest";
import { cases } from "../../scripts/cases";
import { analyzer, findingById } from "../kb";
import { BODY_REGIONS } from "../kb/bodymap";
import { linkedConditions } from "./regions";
import { likelihoodRatios } from "./score";

describe("body map regions", () => {
  it("reference only real findings; main findings are part of the region", () => {
    const ids = new Set<string>();
    for (const r of BODY_REGIONS) {
      expect(ids.has(r.id), `duplicate region ${r.id}`).toBe(false);
      ids.add(r.id);
      for (const f of r.findings) expect(findingById[f], `${r.id}: unknown finding ${f}`).toBeDefined();
      for (const f of r.primary) expect(r.findings, `${r.id}: primary ${f} not in findings`).toContain(f);
    }
  });

  it("links right-lower-quadrant pain to appendicitis first", () => {
    const rlq = BODY_REGIONS.find((r) => r.id === "rlq")!;
    const patient = cases.find((c) => c.top === "appendicitis")!.patient;
    const linked = linkedConditions(analyzer.analyze(patient).results, rlq.findings, findingById);
    expect(linked[0].result.condition.id).toBe("appendicitis");
    expect(linked[0].via).toContain("rlq_pain");
  });

  it("only links conditions where a region finding is at least twice as common, ranked by probability", () => {
    const chest = BODY_REGIONS.find((r) => r.id === "chest")!;
    const linked = linkedConditions(analyzer.analyze(cases[2].patient).results, chest.findings, findingById);
    expect(linked.length).toBeGreaterThan(0);
    for (const { result, via } of linked)
      for (const f of via) expect(likelihoodRatios(result.condition.findings[f], findingById[f].baseRate).positive).toBeGreaterThanOrEqual(2);
    const probs = linked.map((l) => l.result.probability);
    expect(probs).toEqual([...probs].sort((a, b) => b - a));
  });
});

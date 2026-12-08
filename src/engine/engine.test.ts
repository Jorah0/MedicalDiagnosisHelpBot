import { describe, expect, it } from "vitest";
import { cases } from "../../scripts/cases";
import { analyzer, findingById, kb } from "../kb";
import { demoState } from "../state/demo";
import { createAnalyzer } from "./analyzer";
import { collectEvidence, findingApplies } from "./evidence";
import { analyzeHousehold } from "./household";
import type { Patient } from "./types";
import { validateKnowledgeBase } from "./validate";

const person = (p: Partial<Patient> = {}): Patient => ({ id: "t", name: "T", history: [], findings: {}, vitals: {}, updatedAt: 0, ...p });
const yes = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, "present" as const]));
const result = (p: Patient, id: string) => analyzer.analyze(p).results.find((r) => r.condition.id === id);

describe("knowledge base", () => {
  it("has no broken references or out-of-range numbers", () => {
    expect(validateKnowledgeBase(kb)).toEqual([]);
  });

  it("validator catches a broken reference", () => {
    const broken = { ...kb, conditions: [{ ...kb.conditions[0], findings: { no_such_finding: 0.5 } }, ...kb.conditions.slice(1)] };
    expect(validateKnowledgeBase(broken)).toContain(`condition ${kb.conditions[0].id}: unknown finding "no_such_finding"`);
  });
});

describe("calibration scenarios", () => {
  for (const c of cases)
    it(c.title, () => {
      const a = analyzer.analyze(c.patient);
      expect(a.results[0].condition.id).toBe(c.top);
      for (const id of c.alerts ?? []) expect(a.alerts.map((x) => x.id)).toContain(id);
      for (const id of c.screens ?? []) expect(a.screening.map((q) => q.findingId)).toContain(id);
    });

  it("chest pain does not leave unrelated common conditions high", () => {
    const chest = cases.find((c) => c.top === "acs")!.patient;
    expect(result(chest, "uti")!.probability).toBeLessThan(0.01);
  });
});

describe("analysis", () => {
  it("differential plus 'other' sums to 100%", () => {
    for (const p of demoState().patients) {
      const a = analyzer.analyze(p);
      expect(a.results.reduce((s, r) => s + r.probability, a.otherProbability)).toBeCloseTo(1, 9);
    }
  });

  it("an empty record shows baselines with no alerts", () => {
    const a = analyzer.analyze(person());
    expect(a.alerts).toEqual([]);
    expect(a.otherProbability).toBeGreaterThan(0);
  });

  it("never asks about something already answered", () => {
    const p = cases[0].patient;
    const a = analyzer.analyze(p);
    for (const q of [...a.questions, ...a.screening]) expect(a.evidence[q.findingId]).toBeUndefined();
    expect(a.questions.map((q) => q.value)).toEqual([...a.questions.map((q) => q.value)].sort((x, y) => y - x));
  });
});

describe("evidence", () => {
  it("turns vitals into findings; measured normals count as absent", () => {
    const ev = collectEvidence(person({ vitals: { tempC: 38.2, heartRate: 80 }, onsetDays: 30 }));
    expect(ev.fever).toEqual({ state: "present", source: "vitals" });
    expect(ev.tachycardia).toEqual({ state: "absent", source: "vitals" });
    expect(ev.duration_chronic).toEqual({ state: "present", source: "onset" });
  });

  it("a reported answer overrides a derived one", () => {
    const ev = collectEvidence(person({ vitals: { tempC: 37 }, findings: yes("fever") }));
    expect(ev.fever).toEqual({ state: "present", source: "reported" });
  });

  it("history implies other history (immunosuppressant -> immunosuppressed)", () => {
    expect(analyzer.analyze(person({ history: ["med_immunosuppressant"] })).factors).toContain("immunosuppressed");
  });
});

describe("history rules", () => {
  it("drug effects and flare-ups need their prerequisite", () => {
    expect(result(person({ findings: yes("cough") }), "ace_inhibitor_cough")).toBeUndefined();
    expect(result(person({ findings: yes("cough"), history: ["med_ace_inhibitor"] }), "ace_inhibitor_cough")).toBeDefined();
  });

  it("sex-specific conditions are excluded for the other sex", () => {
    expect(result(person({ sex: "male", findings: yes("abdominal_pain") }), "ectopic_pregnancy")).toBeUndefined();
    expect(result(person({ sex: "female", findings: yes("testicular_pain") }), "testicular_torsion")).toBeUndefined();
  });

  it("known history explains symptoms away for routine causes, never for emergencies", () => {
    // COPD accounts for breathlessness (and cough), and breathlessness is a strong sign of pulmonary embolism.
    const a = analyzer.analyze(person({ age: 60, history: ["copd"], findings: yes("cough", "dyspnea") }));
    const explained = (id: string) =>
      a.results.find((r) => r.condition.id === id)!.contributions.some((c) => c.findingId && c.note?.includes("partly explained"));
    expect(explained("viral_uri")).toBe(true);
    expect(explained("pulmonary_embolism")).toBe(false);
    for (const r of a.results.filter((r) => r.condition.severity === "emergent")) expect(explained(r.condition.id)).toBe(false);
  });

  it("a beta-blocker means a normal pulse is ignored rather than counted", () => {
    const pe = result(person({ age: 50, history: ["med_beta_blocker"], vitals: { heartRate: 80 }, findings: yes("dyspnea") }), "pulmonary_embolism")!;
    const line = pe.contributions.find((c) => c.findingId === "tachycardia")!;
    expect(line.log).toBe(0);
    expect(line.note).toMatch(/masked by/);
  });
});

describe("sex-specific findings", () => {
  it("are marked in the knowledge base", () => {
    expect(findingById.missed_period.sex).toBe("female");
    expect(findingById.testicular_pain.sex).toBe("male");
    expect(findingApplies(findingById.testicular_pain, "female")).toBe(false);
    expect(findingApplies(findingById.testicular_pain, undefined)).toBe(true);
    expect(findingApplies(findingById.cough, "male")).toBe(true);
  });

  it("are never suggested as questions for the other sex, even if a condition for both sexes lists them", () => {
    // Today's KB only uses these in sex-limited conditions; this guards future edits.
    const both = {
      ...kb.conditions[0],
      id: "test_both_sexes",
      name: "Test condition",
      severity: "emergent" as const,
      sex: undefined,
      findings: { abdominal_pain: 0.9, vaginal_bleeding: 0.9, testicular_pain: 0.9 },
    };
    const a2 = createAnalyzer({ ...kb, conditions: [...kb.conditions, both] });
    for (const sex of ["male", "female"] as const) {
      const a = a2.analyze(person({ sex, age: 30, findings: yes("abdominal_pain") }));
      const routine = a.questions.map((q) => q.findingId);
      expect(routine, sex).toContain(sex === "male" ? "testicular_pain" : "vaginal_bleeding");
      for (const id of routine) expect(findingApplies(findingById[id], sex), `${sex}: ${id}`).toBe(true);
      // The red-flag screen is a safety net: never hidden by the recorded sex (it may be wrong).
      if (sex === "male") expect(a.screening.map((q) => q.findingId)).toContain("vaginal_bleeding");
    }
  });
});

describe("red flags", () => {
  const alertIds = (p: Patient) => analyzer.analyze(p).alerts.map((a) => a.id);

  it("low SpO2 fires the hypoxia alert", () => {
    expect(alertIds(person({ vitals: { spo2: 89 } }))).toContain("hypoxia");
  });

  it("ectopic screen never fires for a male", () => {
    expect(alertIds(person({ sex: "male", findings: yes("abdominal_pain", "missed_period") }))).not.toContain("ectopic");
    expect(alertIds(person({ sex: "female", findings: yes("abdominal_pain", "missed_period") }))).toContain("ectopic");
  });

  it("sepsis screen needs a sign of infection", () => {
    const vitals = { respRate: 24, systolic: 95 };
    expect(alertIds(person({ vitals }))).not.toContain("sepsis_screen");
    expect(alertIds(person({ vitals, findings: yes("fever") }))).toContain("sepsis_screen");
  });

  it("emergency alerts sort first", () => {
    const order = ["emergency", "urgent", "caution"];
    const levels = analyzer.analyze(cases.find((c) => c.top === "dka")!.patient).alerts.map((a) => a.level);
    expect(levels).toEqual([...levels].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
  });
});

describe("household", () => {
  const members = demoState().patients.filter((p) => p.groupId === "demo-house");

  it("flags carbon monoxide for the demo family", () => {
    const h = analyzeHousehold(analyzer, members);
    expect(h.alerts.map((a) => a.id)).toContain("household_co");
    expect(h.signals[0].conditionId).toBe("co_poisoning");
    expect(h.signals[0].affected).toBe(3);
  });

  it("shared evidence raises a shared cause above the solo estimate", () => {
    const h = analyzeHousehold(analyzer, members);
    for (const m of members) {
      const solo = result(m, "co_poisoning")!.probability;
      const together = h.analyses[m.id].results.find((r) => r.condition.id === "co_poisoning")!.probability;
      expect(together).toBeGreaterThan(solo);
    }
  });
});

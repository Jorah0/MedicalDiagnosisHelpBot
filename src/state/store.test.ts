import { describe, expect, it } from "vitest";
import { demoState } from "./demo";
import { isAppState, reducer } from "./store";

describe("reducer", () => {
  const s = demoState();

  it("setFinding with null clears the answer", () => {
    const on = reducer(s, { type: "setFinding", id: "demo-copd", findingId: "fever", state: "present" });
    expect(on.patients[0].findings.fever).toBe("present");
    const off = reducer(on, { type: "setFinding", id: "demo-copd", findingId: "fever", state: null });
    expect("fever" in off.patients[0].findings).toBe(false);
  });

  it("setFindings records several answers and keeps the rest", () => {
    const next = reducer(s, { type: "setFindings", id: "demo-copd", findings: { rlq_pain: "present", abdominal_pain: "present" } });
    expect(next.patients[0].findings).toMatchObject({ rlq_pain: "present", abdominal_pain: "present", cough: "present" });
  });

  it("toggleHistory adds then removes", () => {
    const a = reducer(s, { type: "toggleHistory", id: "demo-copd", historyId: "asthma" });
    expect(a.patients[0].history).toContain("asthma");
    expect(reducer(a, { type: "toggleHistory", id: "demo-copd", historyId: "asthma" }).patients[0].history).not.toContain("asthma");
  });

  it("removing a household ungroups its members", () => {
    const next = reducer({ ...s, householdView: "demo-house" }, { type: "removeHousehold", id: "demo-house" });
    expect(next.households).toEqual([]);
    expect(next.patients.every((p) => p.groupId === undefined)).toBe(true);
    expect(next.householdView).toBeNull();
  });

  it("switches between the diagnosis and wellbeing apps; households open in diagnosis", () => {
    const mind = reducer(s, { type: "setMode", mode: "mind" });
    expect(mind.mode).toBe("mind");
    expect(reducer(mind, { type: "select", id: "demo-dm" }).mode).toBe("mind");
    expect(reducer(mind, { type: "showHousehold", id: "demo-house" }).mode).toBe("dx");
  });

  it("removing the selected patient selects another", () => {
    expect(reducer(s, { type: "removePatient", id: "demo-copd" }).selectedId).toBe("demo-dm");
  });
});

describe("isAppState", () => {
  it("accepts saved state and rejects other JSON", () => {
    expect(isAppState(JSON.parse(JSON.stringify(demoState())))).toBe(true);
    expect(isAppState({ version: 2, patients: [], households: [] })).toBe(false);
    expect(isAppState(null)).toBe(false);
    expect(isAppState({ version: 1, patients: [] })).toBe(false);
  });
});

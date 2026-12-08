import { describe, expect, it } from "vitest";
import { makeBackup, parseBackup } from "./backup";
import { demoState } from "./demo";

describe("backup file", () => {
  const state = demoState();

  it("round-trips records together with the (still encrypted) vault", () => {
    const vault = { kind: "medidx-vault", version: 1 };
    const parsed = parseBackup(JSON.parse(JSON.stringify(makeBackup(state, vault))));
    expect(parsed.state.patients).toHaveLength(state.patients.length);
    expect(parsed.vault).toEqual(vault);
  });

  it("still accepts an older records-only export", () => {
    const parsed = parseBackup(JSON.parse(JSON.stringify(state)));
    expect(parsed.state.patients[0].id).toBe("demo-copd");
    expect(parsed.vault).toBeNull();
  });

  it("rejects records that would crash the app on every start", () => {
    for (const patients of [[{}], [null], [{ id: "x", name: "y", history: "no", findings: {}, vitals: {} }], [{ id: "x", name: "y", history: [], findings: { cough: "maybe" }, vitals: {} }]])
      expect(() => parseBackup({ ...JSON.parse(JSON.stringify(state)), patients }), JSON.stringify(patients)).toThrow(/Unrecognised/);
    expect(() => parseBackup({ ...JSON.parse(JSON.stringify(state)), households: [{ id: 1 }] })).toThrow(/Unrecognised/);
    expect(() => parseBackup({ ...JSON.parse(JSON.stringify(state)), selectedId: 42 })).toThrow(/Unrecognised/);
  });

  it("rejects anything else", () => {
    expect(() => parseBackup({ kind: "medidx-backup", version: 1, state: { nope: true } })).toThrow(/Unrecognised/);
    expect(() => parseBackup([1, 2, 3])).toThrow(/Unrecognised/);
  });
});

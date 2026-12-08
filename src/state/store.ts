import { useEffect, useReducer } from "react";
import type { FindingState, Patient, Vitals } from "../engine/types";
import { demoState } from "./demo";

export interface Household {
  id: string;
  name: string;
}

export interface AppState {
  version: 1;
  patients: Patient[];
  households: Household[];
  selectedId: string | null;
  /** Household id when the cluster view is shown. */
  householdView: string | null;
  /** Which app is open: differential diagnosis (default) or the wellbeing tracker. */
  mode?: AppMode;
}

export type AppMode = "dx" | "mind";

export type Action =
  | { type: "addPatient"; householdId?: string }
  | { type: "removePatient"; id: string }
  | { type: "select"; id: string }
  | { type: "showHousehold"; id: string }
  | { type: "updatePatient"; id: string; patch: Partial<Patient> }
  | { type: "setFinding"; id: string; findingId: string; state: FindingState | null }
  /** Several answers in one update (e.g. "problem here" on the body map). */
  | { type: "setFindings"; id: string; findings: Record<string, FindingState> }
  | { type: "toggleHistory"; id: string; historyId: string }
  | { type: "setVitals"; id: string; vitals: Vitals }
  | { type: "clearFindings"; id: string }
  | { type: "addHousehold"; name: string; memberId?: string }
  | { type: "renameHousehold"; id: string; name: string }
  | { type: "removeHousehold"; id: string }
  | { type: "replaceAll"; state: AppState }
  | { type: "setMode"; mode: AppMode };

export type Dispatch = (a: Action) => void;

const STORAGE_KEY = "medidx.state.v1";
const newId = () => Math.random().toString(36).slice(2, 10);

const updatePatient = (s: AppState, id: string, fn: (p: Patient) => Patient): AppState => ({
  ...s,
  patients: s.patients.map((p) => (p.id === id ? { ...fn(p), updatedAt: Date.now() } : p)),
});

export function reducer(s: AppState, a: Action): AppState {
  switch (a.type) {
    case "addPatient": {
      const p: Patient = {
        id: newId(),
        name: `Patient ${s.patients.length + 1}`,
        groupId: a.householdId,
        history: [],
        findings: {},
        vitals: {},
        updatedAt: Date.now(),
      };
      return { ...s, patients: [...s.patients, p], selectedId: p.id, householdView: null };
    }
    case "removePatient": {
      const patients = s.patients.filter((p) => p.id !== a.id);
      return { ...s, patients, selectedId: s.selectedId === a.id ? (patients[0]?.id ?? null) : s.selectedId };
    }
    case "select":
      return { ...s, selectedId: a.id, householdView: null };
    case "showHousehold":
      return { ...s, householdView: a.id, mode: "dx" };
    case "setMode":
      return { ...s, mode: a.mode, householdView: a.mode === "mind" ? null : s.householdView };
    case "updatePatient":
      return updatePatient(s, a.id, (p) => ({ ...p, ...a.patch }));
    case "setFinding":
      return updatePatient(s, a.id, (p) => {
        const findings = { ...p.findings };
        if (a.state) findings[a.findingId] = a.state;
        else delete findings[a.findingId];
        return { ...p, findings };
      });
    case "setFindings":
      return updatePatient(s, a.id, (p) => ({ ...p, findings: { ...p.findings, ...a.findings } }));
    case "toggleHistory":
      return updatePatient(s, a.id, (p) => ({
        ...p,
        history: p.history.includes(a.historyId) ? p.history.filter((h) => h !== a.historyId) : [...p.history, a.historyId],
      }));
    case "setVitals":
      return updatePatient(s, a.id, (p) => ({ ...p, vitals: a.vitals }));
    case "clearFindings":
      return updatePatient(s, a.id, (p) => ({ ...p, findings: {}, vitals: {}, onsetDays: undefined }));
    case "addHousehold": {
      const h = { id: newId(), name: a.name };
      const next = { ...s, households: [...s.households, h] };
      return a.memberId ? updatePatient(next, a.memberId, (p) => ({ ...p, groupId: h.id })) : next;
    }
    case "renameHousehold":
      return { ...s, households: s.households.map((h) => (h.id === a.id ? { ...h, name: a.name } : h)) };
    case "removeHousehold":
      return {
        ...s,
        households: s.households.filter((h) => h.id !== a.id),
        patients: s.patients.map((p) => (p.groupId === a.id ? { ...p, groupId: undefined } : p)),
        householdView: s.householdView === a.id ? null : s.householdView,
      };
    case "replaceAll":
      return a.state;
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const optNum = (v: unknown) => v === undefined || (typeof v === "number" && Number.isFinite(v));
const optStr = (v: unknown) => v === undefined || typeof v === "string";

function isPatient(p: unknown): boolean {
  if (!isObj(p) || typeof p.id !== "string" || typeof p.name !== "string") return false;
  if (!Array.isArray(p.history) || !p.history.every((h) => typeof h === "string")) return false;
  if (!isObj(p.findings) || !Object.values(p.findings).every((s) => s === "present" || s === "absent")) return false;
  if (!isObj(p.vitals) || !Object.values(p.vitals).every(optNum)) return false;
  return optNum(p.age) && optNum(p.onsetDays) && optStr(p.groupId) && optStr(p.notes) && (p.sex === undefined || p.sex === "female" || p.sex === "male");
}

/**
 * Accepts only state saved by this version, checked down to each person, so a damaged or hostile file (or saved
 * value) can't crash the app on every start.
 */
export function isAppState(v: unknown): v is AppState {
  if (!isObj(v) || v.version !== 1 || !Array.isArray(v.patients) || !Array.isArray(v.households)) return false;
  if (!v.patients.every(isPatient)) return false;
  if (!v.households.every((h) => isObj(h) && typeof h.id === "string" && typeof h.name === "string")) return false;
  const idOrNull = (x: unknown) => x === null || typeof x === "string";
  return idOrNull(v.selectedId) && idOrNull(v.householdView) && (v.mode === undefined || v.mode === "dx" || v.mode === "mind");
}

function load(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isAppState(parsed)) return parsed;
    }
  } catch {
    // Unreadable or blocked storage: fall back to the demo cases.
  }
  return demoState();
}

/** App state persisted to localStorage on every change. */
export function useAppState() {
  const [state, dispatch] = useReducer(reducer, undefined, load);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage full or blocked (e.g. private mode): keep working in memory.
    }
  }, [state]);
  return [state, dispatch] as const;
}

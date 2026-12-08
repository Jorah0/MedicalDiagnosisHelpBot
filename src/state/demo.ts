import type { FindingState } from "../engine/types";
import type { AppState } from "./store";

const answers = (yes: string[], no: string[] = []) => {
  const out: Record<string, FindingState> = {};
  yes.forEach((id) => (out[id] = "present"));
  no.forEach((id) => (out[id] = "absent"));
  return out;
};

/** Demo cases showing the key features: flare-ups, DKA, a drug side effect, and a carbon-monoxide household. */
export function demoState(): AppState {
  const now = Date.now();
  return {
    version: 1,
    patients: [
      {
        id: "demo-copd",
        name: "Walter H. (demo)",
        age: 68,
        sex: "male",
        history: ["copd", "smoker", "hypertension", "med_ace_inhibitor"],
        findings: answers(["cough", "dyspnea", "productive_cough", "wheezing"], ["chest_pain"]),
        vitals: { tempC: 37.4, heartRate: 98, respRate: 24, spo2: 92 },
        onsetDays: 3,
        updatedAt: now,
        notes: "Known COPD. Three days of worse breathlessness and sputum.",
      },
      {
        id: "demo-dm",
        name: "Priya S. (demo)",
        age: 24,
        sex: "female",
        history: ["diabetes", "med_insulin"],
        findings: answers(["vomiting", "nausea", "abdominal_pain", "polyuria_polydipsia", "fatigue"]),
        vitals: { glucose: 410, heartRate: 116, respRate: 26 },
        onsetDays: 1,
        updatedAt: now,
        notes: "Type 1 diabetes, missed insulin doses during a stomach bug.",
      },
      {
        id: "demo-cough",
        name: "Maria L. (demo)",
        age: 58,
        sex: "female",
        history: ["hypertension", "med_ace_inhibitor", "gerd"],
        findings: answers(["cough"], ["fever", "productive_cough", "dyspnea", "heartburn"]),
        vitals: {},
        onsetDays: 45,
        updatedAt: now,
        notes: "Dry cough for six weeks; lisinopril started two months ago.",
      },
      {
        id: "demo-h1",
        name: "Tom K. (demo)",
        age: 41,
        sex: "male",
        groupId: "demo-house",
        history: ["fuel_burning_appliance"],
        findings: answers(["headache", "dizziness", "nausea"], ["fever"]),
        vitals: { spo2: 99 },
        onsetDays: 0,
        updatedAt: now,
        notes: "Headaches improve at work, worse at home since the cold snap.",
      },
      {
        id: "demo-h2",
        name: "Anna K. (demo)",
        age: 39,
        sex: "female",
        groupId: "demo-house",
        history: ["migraine"],
        findings: answers(["headache", "nausea", "fatigue"], ["fever", "photophobia"]),
        vitals: {},
        onsetDays: 0,
        updatedAt: now,
      },
      {
        id: "demo-h3",
        name: "Lily K. (demo)",
        age: 8,
        sex: "female",
        groupId: "demo-house",
        history: [],
        findings: answers(["headache", "dizziness", "vomiting"]),
        vitals: {},
        onsetDays: 0,
        updatedAt: now,
      },
    ],
    households: [{ id: "demo-house", name: "K. household (demo)" }],
    selectedId: "demo-copd",
    householdView: null,
  };
}

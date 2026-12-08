import type { FindingState, Patient, Sex, Vitals } from "../src/engine/types";
import { demoState } from "../src/state/demo";

/** A calibration case: a presentation and what a clinician would expect the model to say about it. */
export interface Case {
  title: string;
  patient: Patient;
  /** Condition expected to rank first. */
  top: string;
  /** Alert ids that must fire. */
  alerts?: string[];
  /** Red-flag screening questions (finding ids) that must be offered. */
  screens?: string[];
}

let n = 0;
function patient(
  age: number,
  sex: Sex,
  yes: string[],
  opts: { no?: string[]; history?: string[]; vitals?: Vitals; onsetDays?: number } = {},
): Patient {
  const findings: Record<string, FindingState> = {};
  yes.forEach((id) => (findings[id] = "present"));
  (opts.no ?? []).forEach((id) => (findings[id] = "absent"));
  return {
    id: `case-${++n}`,
    name: `Case ${n}`,
    age,
    sex,
    history: opts.history ?? [],
    findings,
    vitals: opts.vitals ?? {},
    onsetDays: opts.onsetDays,
    updatedAt: 0,
  };
}

const demo = Object.fromEntries(demoState().patients.map((p) => [p.id, p]));

export const cases: Case[] = [
  {
    title: "Flu-like illness in winter",
    patient: patient(30, "male", ["fever", "chills", "myalgia", "cough", "headache", "fatigue"], { onsetDays: 2 }),
    top: "influenza",
  },
  {
    title: "Child with exudative sore throat, no cough",
    patient: patient(9, "female", ["sore_throat", "tonsillar_exudate", "fever", "lymphadenopathy"], {
      no: ["cough"],
      onsetDays: 2,
    }),
    top: "strep_pharyngitis",
  },
  {
    title: "Exertional radiating chest pain with sweating",
    patient: patient(62, "male", ["chest_pain", "chest_pain_exertional", "chest_pain_radiating", "diaphoresis", "dyspnea"], {
      history: ["hypertension", "smoker", "hyperlipidemia"],
      onsetDays: 0,
    }),
    top: "acs",
    alerts: ["cardiac_chest_pain"],
  },
  { title: "Demo: COPD flare", patient: demo["demo-copd"], top: "copd_exacerbation" },
  { title: "Demo: DKA", patient: demo["demo-dm"], top: "dka", alerts: ["hyperglycemia_crisis"] },
  { title: "Demo: ACE-inhibitor cough", patient: demo["demo-cough"], top: "ace_inhibitor_cough" },
  {
    title: "Typical migraine in a known migraineur",
    patient: patient(30, "female", ["headache", "unilateral_headache", "photophobia", "nausea"], {
      history: ["migraine"],
      onsetDays: 0,
    }),
    top: "migraine_attack",
    screens: ["thunderclap_headache", "neck_stiffness"],
  },
  {
    title: "Young man with right-lower-quadrant pain",
    patient: patient(19, "male", ["abdominal_pain", "rlq_pain", "nausea", "poor_appetite"], { onsetDays: 1 }),
    top: "appendicitis",
    screens: ["peritoneal_signs"],
  },
  {
    title: "Uncomplicated urinary symptoms",
    patient: patient(28, "female", ["dysuria", "urinary_frequency", "suprapubic_pain"], { no: ["fever", "flank_pain"], onsetDays: 2 }),
    top: "uti",
  },
  {
    title: "Sudden one-sided weakness with AF",
    patient: patient(75, "male", ["focal_weakness", "facial_droop", "speech_difficulty"], { history: ["afib"], onsetDays: 0 }),
    top: "stroke",
    alerts: ["stroke_signs"],
  },
  {
    title: "Hives and wheeze after exposure",
    patient: patient(22, "female", ["hives", "lip_swelling", "wheezing"], { history: ["severe_allergy"], onsetDays: 0 }),
    top: "anaphylaxis",
    alerts: ["anaphylaxis"],
  },
];

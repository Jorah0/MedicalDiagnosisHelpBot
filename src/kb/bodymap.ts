/**
 * Body-map regions: which findings belong to each area of the body.
 * `primary` findings are recorded when the user marks "problem here" (e.g. pain in that spot).
 * Shapes live in the UI (src/ui/BodyMap.tsx); this file is data only.
 */
export interface BodyRegion {
  id: string;
  label: string;
  /** Which figure shows it; "chip" regions have no shape (whole body, skin). */
  view: "front" | "back" | "both" | "chip";
  primary: string[];
  findings: string[];
}

export const BODY_REGIONS: BodyRegion[] = [
  {
    id: "general",
    label: "Whole body / general",
    view: "chip",
    primary: [],
    findings: ["fever", "chills", "rigors", "fatigue", "myalgia", "night_sweats", "weight_loss", "weight_gain", "poor_appetite", "heat_intolerance", "cold_intolerance", "polyuria_polydipsia", "lymphadenopathy"],
  },
  {
    id: "skin",
    label: "Skin",
    view: "chip",
    primary: [],
    findings: ["rash", "hives", "red_warm_skin", "dry_skin", "pallor", "jaundice", "lip_swelling"],
  },
  {
    id: "head",
    label: "Head",
    view: "both",
    primary: ["headache"],
    findings: ["headache", "thunderclap_headache", "unilateral_headache", "aura", "photophobia", "confusion", "dizziness", "vertigo", "seizure"],
  },
  {
    id: "face",
    label: "Face, eyes & sinuses",
    view: "front",
    primary: ["facial_pain"],
    findings: ["facial_pain", "nasal_congestion", "rhinorrhea", "sneezing", "itchy_eyes", "blurred_vision", "loss_of_smell_taste", "facial_droop", "speech_difficulty", "lip_swelling"],
  },
  { id: "ears", label: "Ears", view: "front", primary: ["ear_pain"], findings: ["ear_pain", "vertigo"] },
  {
    id: "throat",
    label: "Throat & front of neck",
    view: "front",
    primary: ["sore_throat"],
    findings: ["sore_throat", "tonsillar_exudate", "hoarseness", "lymphadenopathy", "throat_swelling"],
  },
  { id: "back_neck", label: "Back of neck", view: "back", primary: [], findings: ["neck_stiffness", "headache"] },
  {
    id: "chest",
    label: "Chest",
    view: "front",
    primary: ["chest_pain"],
    findings: ["chest_pain", "chest_pain_exertional", "chest_pain_radiating", "pleuritic_chest_pain", "palpitations", "dyspnea", "wheezing", "orthopnea", "cough", "productive_cough", "hemoptysis", "heartburn", "diaphoresis"],
  },
  {
    id: "ruq",
    label: "Upper right abdomen",
    view: "front",
    primary: ["ruq_pain", "abdominal_pain"],
    findings: ["ruq_pain", "abdominal_pain", "pain_after_fatty_meals", "jaundice", "nausea", "vomiting"],
  },
  {
    id: "epigastric",
    label: "Upper middle abdomen",
    view: "front",
    primary: ["epigastric_pain", "abdominal_pain"],
    findings: ["epigastric_pain", "abdominal_pain", "heartburn", "nausea", "vomiting"],
  },
  { id: "luq", label: "Upper left abdomen", view: "front", primary: ["abdominal_pain"], findings: ["abdominal_pain", "nausea", "vomiting", "bloating"] },
  {
    id: "central",
    label: "Middle abdomen",
    view: "front",
    primary: ["abdominal_pain"],
    findings: ["abdominal_pain", "bloating", "diarrhea", "constipation", "bloody_stool", "colicky_pain", "peritoneal_signs"],
  },
  {
    id: "rlq",
    label: "Lower right abdomen",
    view: "front",
    primary: ["rlq_pain", "abdominal_pain"],
    findings: ["rlq_pain", "abdominal_pain", "peritoneal_signs", "nausea", "poor_appetite"],
  },
  {
    id: "llq",
    label: "Lower left abdomen",
    view: "front",
    primary: ["llq_pain", "abdominal_pain"],
    findings: ["llq_pain", "abdominal_pain", "constipation", "diarrhea", "bloody_stool"],
  },
  {
    id: "suprapubic",
    label: "Lower middle (bladder)",
    view: "front",
    primary: ["suprapubic_pain"],
    findings: ["suprapubic_pain", "dysuria", "urinary_frequency", "hematuria"],
  },
  { id: "pelvis", label: "Pelvis & genitals", view: "front", primary: [], findings: ["vaginal_discharge", "vaginal_bleeding", "missed_period", "testicular_pain"] },
  { id: "upper_back", label: "Upper back", view: "back", primary: ["back_pain"], findings: ["back_pain", "chest_pain_radiating"] },
  { id: "flanks", label: "Flanks (kidneys)", view: "back", primary: ["flank_pain"], findings: ["flank_pain", "colicky_pain", "hematuria", "dysuria"] },
  { id: "lower_back", label: "Lower back", view: "back", primary: ["back_pain"], findings: ["back_pain", "numbness_tingling", "focal_weakness"] },
  {
    id: "arms",
    label: "Arms & hands",
    view: "both",
    primary: [],
    findings: ["numbness_tingling", "focal_weakness", "tremor", "joint_pain", "joint_swelling_single", "red_warm_skin", "rash"],
  },
  {
    id: "legs",
    label: "Legs & feet",
    view: "both",
    primary: [],
    findings: ["leg_swelling", "unilateral_leg_swelling", "calf_pain", "joint_pain", "joint_swelling_single", "numbness_tingling", "focal_weakness", "red_warm_skin"],
  },
];

import type { RedFlagContext, RedFlagRule } from "../engine/types";

/** The subset of `ids` that are present. */
const present = (ctx: RedFlagContext, ids: string[]) => ids.filter((id) => ctx.has(id));
const ifPresent = (id: string) => (ctx: RedFlagContext) => (ctx.has(id) ? [id] : null);

/**
 * Emergency/urgent triage rules. They run independently of the probabilities, so a dangerous
 * combination is flagged even when no single condition scores high.
 */
export const redFlags: RedFlagRule[] = [
  {
    id: "stroke_signs",
    level: "emergency",
    title: "Possible stroke (BE-FAST signs)",
    advice: "Call emergency services now. Note the time the person was last known well — treatment is time-critical.",
    test: (e) => {
      const n = present(e, ["focal_weakness", "facial_droop", "speech_difficulty"]);
      return n.length ? n : null;
    },
  },
  {
    id: "thunderclap",
    level: "emergency",
    title: "Sudden 'worst-ever' headache",
    advice: "Emergency evaluation to exclude bleeding in the brain (CT head).",
    test: ifPresent("thunderclap_headache"),
  },
  {
    id: "meningism",
    level: "emergency",
    title: "Fever with stiff neck or confusion",
    advice: "Possible meningitis or sepsis — emergency care now.",
    test: (e) =>
      e.has("fever") && (e.has("neck_stiffness") || e.has("confusion"))
        ? ["fever", ...present(e, ["neck_stiffness", "confusion"])]
        : null,
  },
  {
    id: "cardiac_chest_pain",
    level: "emergency",
    title: "Chest pain with high-risk features",
    advice: "Treat as possible heart attack or pulmonary embolism until proven otherwise — emergency care and ECG now.",
    test: (e) => {
      if (!e.has("chest_pain") && !e.has("chest_pain_exertional")) return null;
      const n = present(e, ["chest_pain_radiating", "diaphoresis", "dyspnea", "syncope", "hypotension", "hypoxia"]);
      return n.length ? ["chest_pain", ...n] : null;
    },
  },
  {
    id: "anaphylaxis",
    level: "emergency",
    title: "Possible anaphylaxis",
    advice: "Use an adrenaline (epinephrine) auto-injector if available and call emergency services.",
    test: (e) =>
      e.has("throat_swelling")
        ? ["throat_swelling"]
        : (e.has("hives") || e.has("lip_swelling")) && (e.has("wheezing") || e.has("dyspnea") || e.has("hypotension"))
          ? present(e, ["hives", "lip_swelling", "wheezing", "dyspnea", "hypotension"])
          : null,
  },
  {
    id: "hypoxia",
    level: "emergency",
    title: "Low oxygen saturation",
    advice: "SpO₂ below 92% needs urgent medical assessment and likely oxygen.",
    test: (e) => {
      const s = e.patient.vitals.spo2;
      return s !== undefined && s < 92 ? [`SpO₂ ${s}%`] : null;
    },
  },
  {
    id: "shock",
    level: "emergency",
    title: "Low blood pressure / possible shock",
    advice: "Systolic BP under 90 with symptoms needs emergency care.",
    test: ifPresent("hypotension"),
  },
  {
    id: "extreme_vitals",
    level: "emergency",
    title: "Severely abnormal vital signs",
    advice: "Vital signs in a dangerous range — emergency assessment.",
    test: (e) => {
      const v = e.patient.vitals;
      const out: string[] = [];
      if (v.heartRate !== undefined && (v.heartRate > 130 || v.heartRate < 40)) out.push(`HR ${v.heartRate}`);
      if (v.respRate !== undefined && (v.respRate > 30 || v.respRate < 8)) out.push(`RR ${v.respRate}`);
      if (v.tempC !== undefined && (v.tempC >= 40.5 || v.tempC < 35)) out.push(`Temp ${v.tempC} °C`);
      return out.length ? out : null;
    },
  },
  {
    id: "sepsis_screen",
    level: "emergency",
    title: "Possible sepsis (qSOFA-style screen)",
    advice: "Suspected infection with ≥2 of: fast breathing, low BP, confusion — emergency care.",
    test: (e) => {
      const v = e.patient.vitals;
      const out: string[] = [];
      if ((v.respRate ?? 0) >= 22 || e.has("tachypnea")) out.push("fast breathing");
      if ((v.systolic !== undefined && v.systolic <= 100) || e.has("hypotension")) out.push("low/borderline BP");
      if (e.has("confusion")) out.push("confusion");
      const infection = e.has("fever") || e.has("rigors") || e.has("hypothermia");
      return infection && out.length >= 2 ? out : null;
    },
  },
  {
    id: "hypoglycemia_severe",
    level: "emergency",
    title: "Low blood sugar",
    advice: "Give fast-acting sugar if able to swallow safely; emergency care if confused, drowsy or seizing.",
    test: (e) => {
      const g = e.patient.vitals.glucose;
      if (g !== undefined && g < 54) return [`glucose ${g} mg/dL`];
      return e.has("hypoglycemia_measured") && (e.has("confusion") || e.has("seizure"))
        ? ["low glucose", ...present(e, ["confusion", "seizure"])]
        : null;
    },
  },
  {
    id: "hyperglycemia_crisis",
    level: "urgent",
    title: "Very high blood sugar",
    advice:
      "Glucose ≥400 mg/dL, or high glucose with vomiting — same-day assessment for DKA/HHS; emergency care if drowsy or breathing fast.",
    test: (e) => {
      const g = e.patient.vitals.glucose;
      if (g !== undefined && g >= 400) return [`glucose ${g} mg/dL`];
      return e.has("hyperglycemia") && e.has("vomiting") ? ["high glucose", "vomiting"] : null;
    },
  },
  {
    id: "suicide_risk",
    level: "emergency",
    title: "Thoughts of self-harm or suicide",
    advice: "Stay with the person. Contact a crisis line (e.g. 988 in the US) or local emergency services now.",
    test: ifPresent("suicidal_ideation"),
  },
  {
    id: "testicular",
    level: "emergency",
    title: "Acute testicular pain",
    advice: "Possible testicular torsion — emergency surgical assessment (time-critical, ~6 h window).",
    test: ifPresent("testicular_pain"),
  },
  {
    id: "ectopic",
    level: "emergency",
    title: "Abdominal pain or bleeding with possible pregnancy",
    advice: "Rule out ectopic pregnancy urgently (pregnancy test, ultrasound).",
    test: (e) => {
      if (e.patient.sex === "male" || !(e.has("missed_period") || e.factors.has("pregnant"))) return null;
      const n = present(e, ["abdominal_pain", "vaginal_bleeding", "syncope", "dizziness"]);
      return n.length && (e.has("abdominal_pain") || e.has("vaginal_bleeding")) ? n : null;
    },
  },
  {
    id: "gi_bleed",
    level: "urgent",
    title: "Blood in stool / black stool",
    advice: "Same-day medical assessment. Emergency care if dizzy, fainting, or heavy bleeding.",
    test: (e) =>
      e.has("bloody_stool") ? ["bloody_stool", ...present(e, ["dizziness", "syncope", "tachycardia", "hypotension"])] : null,
  },
  {
    id: "anticoag_bleed",
    level: "urgent",
    title: "Bleeding or head symptoms on a blood thinner",
    advice: "Anticoagulated patients with bleeding, head injury or new severe headache need urgent assessment.",
    test: (e) => {
      if (!e.factors.has("med_anticoagulant")) return null;
      const n = present(e, ["bloody_stool", "hemoptysis", "hematuria", "thunderclap_headache", "vaginal_bleeding"]);
      return n.length ? n : null;
    },
  },
  {
    id: "hemoptysis",
    level: "urgent",
    title: "Coughing up blood",
    advice: "Needs prompt evaluation (chest imaging).",
    test: ifPresent("hemoptysis"),
  },
  {
    id: "syncope",
    level: "urgent",
    title: "Fainting",
    advice: "Fainting needs an ECG and assessment for cardiac causes, especially with exertion or palpitations.",
    test: ifPresent("syncope"),
  },
  {
    id: "immunosuppressed_fever",
    level: "urgent",
    title: "Fever in an immunosuppressed person",
    advice:
      "Fever with immunosuppression (chemotherapy, transplant, HIV) needs same-day assessment — possible neutropenic sepsis.",
    test: (e) => (e.has("fever") && e.factors.has("immunosuppressed") ? ["fever", "immunosuppressed"] : null),
  },
  {
    id: "hypertensive_emergency",
    level: "emergency",
    title: "Very high BP with symptoms",
    advice: "BP ≥180/120 with headache, chest pain, confusion or neurologic symptoms may be a hypertensive emergency.",
    test: (e) => {
      if (!e.has("severe_hypertension")) return null;
      const n = present(e, ["headache", "chest_pain", "confusion", "focal_weakness", "blurred_vision", "dyspnea"]);
      return n.length ? ["severe_hypertension", ...n] : null;
    },
  },
  {
    id: "surgical_abdomen",
    level: "urgent",
    title: "Signs of peritoneal irritation",
    advice: "Rebound or guarding suggests a surgical abdomen — urgent surgical assessment.",
    test: ifPresent("peritoneal_signs"),
  },
  {
    id: "back_pain_red_flags",
    level: "urgent",
    title: "Back pain with red-flag features",
    advice: "Back pain with fever, weight loss or cancer history needs prompt evaluation (infection, malignancy).",
    test: (e) => {
      if (!e.has("back_pain")) return null;
      const n = present(e, ["fever", "weight_loss"]);
      if (e.factors.has("cancer")) n.push("cancer history");
      if (e.factors.has("immunosuppressed")) n.push("immunosuppressed");
      return n.length ? ["back_pain", ...n] : null;
    },
  },
  {
    id: "seizure",
    level: "emergency",
    title: "Seizure",
    advice: "A seizure — especially a first one — needs emergency evaluation.",
    test: ifPresent("seizure"),
  },
  {
    id: "septic_joint",
    level: "urgent",
    title: "Hot swollen joint with fever",
    advice: "Exclude septic arthritis — same-day joint aspiration.",
    test: (e) => (e.has("joint_swelling_single") && e.has("fever") ? ["joint_swelling_single", "fever"] : null),
  },
];

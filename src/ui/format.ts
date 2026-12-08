import type { Analysis, AlertLevel, BodySystem } from "../engine/types";

/** Probability for display: never shows 100% or a bare 0% for a non-zero value. */
export function pct(p: number) {
  if (p >= 0.995) return ">99%";
  if (p >= 0.1) return `${Math.round(p * 100)}%`;
  if (p >= 0.01) return `${(p * 100).toFixed(1)}%`;
  return p > 0 ? "<1%" : "0%";
}

/** A natural-log odds change shown as a multiplier, e.g. ×3.2. */
export function oddsMult(log: number) {
  const m = Math.exp(log);
  return m >= 10 ? `×${m.toFixed(0)}` : m >= 1 ? `×${m.toFixed(1)}` : `×${m.toFixed(2)}`;
}

export function initials(name: string) {
  return (
    name
      .replace(/\(.*?\)/g, "")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}

/** Alerts are sorted most severe first. */
export const worstAlert = (a?: Analysis): AlertLevel | null => (a?.alerts.length ? a.alerts[0].level : null);

export const SYSTEM_LABELS: Record<BodySystem, string> = {
  general: "General",
  respiratory: "Respiratory",
  ent: "Ear, nose & throat",
  cardiovascular: "Heart & circulation",
  gastrointestinal: "Digestive",
  genitourinary: "Urinary",
  neurological: "Neurological",
  psychiatric: "Mood & mental health",
  musculoskeletal: "Muscles & joints",
  skin: "Skin",
  endocrine: "Hormonal & metabolic",
  allergy: "Allergy",
  reproductive: "Reproductive",
  measurement: "Measurements",
};

export const ALERT_ICONS: Record<AlertLevel, string> = { emergency: "⛔", urgent: "⚠️", caution: "ℹ️" };

/** Every word of the query appears in the label or one of its synonyms. */
export function matchesQuery(query: string, label: string, synonyms: string[] = []) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [label, ...synonyms].join(" ").toLowerCase();
  return q.split(/\s+/).every((w) => hay.includes(w));
}

/** Lower-cases a leading capital for mid-sentence use, but leaves acronyms and units ("SpO₂", "°C") alone. */
export const midSentence = (s = "") => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

import { conditions } from "../kb/conditions.ts";
import { findings } from "../kb/findings.ts";
import { history } from "../kb/history.ts";
import { redFlags } from "../kb/redflags.ts";

/**
 * The only words that may reach the AI prompt: knowledge-base labels and the app's own alert titles.
 * A closed vocabulary means free text (an imported file, a renamed record) can't inject instructions or names.
 */
export const FINDING_LABELS = findings.map((f) => f.label);
export const HISTORY_LABELS = history.map((h) => h.label);
export const CONDITION_NAMES = conditions.map((c) => c.name);

/** Alert id -> title, covering every alert the analyzer and household analysis can raise. */
export const ALERT_TITLES: Record<string, string> = {
  ...Object.fromEntries(redFlags.map((r) => [r.id, r.title])),
  ...Object.fromEntries(conditions.filter((c) => c.severity === "emergent").map((c) => [`dontmiss_${c.id}`, `Don't miss: ${c.name}`])),
  household_co: "Several people in one home with headache, dizziness or nausea (possible carbon monoxide)",
  household_gi: "Several people in one home with vomiting or diarrhoea",
};
export const ALERT_IDS = Object.keys(ALERT_TITLES);

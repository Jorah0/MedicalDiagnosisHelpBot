import { z } from "zod";
import { findings } from "../kb/findings.ts";
import { ALERT_IDS, CONDITION_NAMES, FINDING_LABELS, HISTORY_LABELS } from "./vocab.ts";

const vital = z.number().min(0).max(1000).optional();
const oneOf = (words: string[]) => z.enum(words as [string, ...string[]]);

/**
 * What leaves the browser for AI assist: a de-identified clinical summary.
 * `.strict()` rejects any other field, so a name, notes or record id can never ride along, and every string must
 * come from the knowledge base's closed vocabulary, so no free text can reach the prompt.
 */
export const CaseSummarySchema = z
  .object({
    age: z.number().int().min(0).max(120).optional(),
    sex: z.enum(["female", "male"]).optional(),
    onsetDays: z.number().min(0).max(36500).optional(),
    present: z.array(oneOf(FINDING_LABELS)).max(150),
    absent: z.array(oneOf(FINDING_LABELS)).max(150),
    history: z.array(oneOf(HISTORY_LABELS)).max(80),
    vitals: z
      .object({ tempC: vital, heartRate: vital, respRate: vital, spo2: vital, systolic: vital, diastolic: vital, glucose: vital })
      .strict(),
    differential: z.array(z.object({ name: oneOf(CONDITION_NAMES), probability: z.number().min(0).max(1) }).strict()).max(10),
    otherProbability: z.number().min(0).max(1),
    /** Alert ids; the server supplies the titles. */
    alerts: z.array(oneOf(ALERT_IDS)).max(40),
  })
  .strict();

export type CaseSummary = z.infer<typeof CaseSummarySchema>;

const FINDING_IDS = findings.map((f) => f.id) as [string, ...string[]];

/** The model's structured answer (enforced with structured outputs). */
export const AiOpinionSchema = z.object({
  summary: z.string().describe("One or two sentences: how well the ranked differential explains the case."),
  considerations: z
    .array(
      z.object({
        name: z.string(),
        rarity: z.enum(["common", "uncommon", "rare"]),
        urgency: z.enum(["routine", "urgent", "emergent"]),
        inKnowledgeBase: z.boolean().describe("True if this condition already appears in the provided differential."),
        reasoning: z.string().describe("1-3 sentences tying the given findings to this condition."),
        supportingFindings: z.array(z.string()),
        nextSteps: z.array(z.string()).describe("Tests or examinations that would confirm or exclude it."),
      }),
    )
    .describe("Up to 6, most important first."),
  suggestedFindings: z
    .array(z.object({ findingId: z.enum(FINDING_IDS), why: z.string() }))
    .describe("Up to 6 unanswered checklist findings whose answer would best separate the considerations."),
  caveats: z.string().describe("Limits of this opinion, or an empty string."),
});

export type AiOpinion = z.infer<typeof AiOpinionSchema>;

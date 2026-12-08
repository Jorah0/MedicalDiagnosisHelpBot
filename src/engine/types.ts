// Knowledge base -------------------------------------------------------------

export type Severity = "routine" | "urgent" | "emergent";
export type ConditionKind = "acute" | "chronic" | "exacerbation" | "drug-related";
/** How a condition can affect several people at once (household analysis). */
export type SharedCause = "contagious" | "foodborne" | "environmental";
export type BodySystem =
  | "general"
  | "respiratory"
  | "ent"
  | "cardiovascular"
  | "gastrointestinal"
  | "genitourinary"
  | "neurological"
  | "psychiatric"
  | "musculoskeletal"
  | "skin"
  | "endocrine"
  | "allergy"
  | "reproductive"
  | "measurement";
export type Sex = "female" | "male";

export interface AgeBand {
  min: number;
  /** Exclusive. */
  max: number;
  /** Multiplies the prior; 0 excludes the condition. */
  mult: number;
}

export interface Condition {
  id: string;
  name: string;
  system: BodySystem;
  /** Share of presentations this condition explains before any evidence. */
  prior: number;
  severity: Severity;
  kind: ConditionKind;
  shared?: SharedCause;
  ageBands?: AgeBand[];
  /** Prior multiplier by sex; 0 excludes. */
  sex?: Partial<Record<Sex, number>>;
  /** Flare-ups and drug effects: only likely with one of these history items. */
  requires?: { anyOf: string[]; otherwise: number };
  /** History item that means "this condition is already diagnosed". */
  historyId?: string;
  /** History id -> relative risk. */
  riskFactors?: Record<string, number>;
  /** Finding id -> P(finding present | condition). */
  findings: Record<string, number>;
  summary: string;
  nextSteps: string[];
}

export interface Finding {
  id: string;
  label: string;
  system: BodySystem;
  /** P(finding present) across all presentations. */
  baseRate: number;
  /** Findings in the same group are correlated and partly discounted. */
  group?: string;
  question?: string;
  synonyms?: string[];
  /** Derived from a measurement (vitals) rather than asked. */
  derived?: boolean;
  /** Only applies to this sex (e.g. missed period); not offered for the other. */
  sex?: Sex;
}

export type HistoryKind = "condition" | "medication" | "status" | "exposure";

export interface HistoryItem {
  id: string;
  label: string;
  kind: HistoryKind;
  synonyms?: string[];
  /** Present finding id -> how much of it this item can account for (0–1). */
  explains?: Record<string, number>;
  /** Findings whose absence is unreliable with this item (e.g. beta-blockers and tachycardia). */
  masks?: string[];
  /** Other history items that follow from this one. */
  implies?: string[];
}

export interface KnowledgeBase {
  findings: Finding[];
  conditions: Condition[];
  history: HistoryItem[];
  redFlags: RedFlagRule[];
}

// Patient --------------------------------------------------------------------

export type FindingState = "present" | "absent";

export interface Vitals {
  tempC?: number;
  heartRate?: number;
  respRate?: number;
  spo2?: number;
  systolic?: number;
  diastolic?: number;
  /** mg/dL */
  glucose?: number;
}

export interface Patient {
  id: string;
  name: string;
  age?: number;
  sex?: Sex;
  groupId?: string;
  history: string[];
  findings: Record<string, FindingState>;
  vitals: Vitals;
  onsetDays?: number;
  notes?: string;
  updatedAt: number;
}

// Analysis -------------------------------------------------------------------

export type EvidenceSource = "reported" | "vitals" | "onset";
export interface Evidence {
  state: FindingState;
  source: EvidenceSource;
}
export type EvidenceMap = Record<string, Evidence>;

export interface Explanation {
  findingId: string;
  historyId: string;
  strength: number;
}

export type ContributionKind = "prior" | "age" | "sex" | "requirement" | "risk" | "household" | "finding";

/** One line of the "why this estimate" breakdown. `log` is the natural-log odds change. */
export interface Contribution {
  kind: ContributionKind;
  label: string;
  log: number;
  note?: string;
  findingId?: string;
  state?: FindingState;
}

export interface ConditionResult {
  condition: Condition;
  probability: number;
  logScore: number;
  /** Share of this condition's discriminating findings that have been assessed. */
  coverage: number;
  contributions: Contribution[];
  /** Already diagnosed (its historyId is on record). */
  known: boolean;
  excluded: boolean;
  supporting: string[];
  opposing: string[];
}

export type AlertLevel = "emergency" | "urgent" | "caution";

export interface Alert {
  id: string;
  level: AlertLevel;
  title: string;
  advice: string;
  because: string[];
}

export interface Question {
  findingId: string;
  question: string;
  value: number;
  /** Conditions this answer would move most. */
  affects: string[];
  measurement: boolean;
}

export interface HouseholdAdjustment {
  lr: number;
  note: string;
}

export interface AnalyzeOptions {
  householdLR?: Record<string, HouseholdAdjustment>;
  limit?: number;
}

export interface Analysis {
  patientId: string;
  results: ConditionResult[];
  /** Probability that the presentation is explained by something outside the knowledge base. */
  otherProbability: number;
  alerts: Alert[];
  questions: Question[];
  screening: Question[];
  evidence: EvidenceMap;
  explanations: Explanation[];
  factors: string[];
}

export interface Analyzer {
  kb: KnowledgeBase;
  analyze(patient: Patient, options?: AnalyzeOptions): Analysis;
}

// Red-flag rules ---------------------------------------------------------------

export interface RedFlagContext {
  patient: Patient;
  evidence: EvidenceMap;
  factors: Set<string>;
  has(findingId: string): boolean;
}

export interface RedFlagRule {
  id: string;
  level: AlertLevel;
  title: string;
  advice: string;
  /** Returns the reasons (finding ids or short text) when the rule fires, else null. */
  test(ctx: RedFlagContext): string[] | null;
}

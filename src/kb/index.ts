import { createAnalyzer } from "../engine/analyzer";
import type { KnowledgeBase } from "../engine/types";
import { conditions } from "./conditions";
import { findings } from "./findings";
import { history } from "./history";
import { redFlags } from "./redflags";

export const kb: KnowledgeBase = { findings, conditions, history, redFlags };
export const analyzer = createAnalyzer(kb);
export const findingById = Object.fromEntries(findings.map((f) => [f.id, f]));
export const historyById = Object.fromEntries(history.map((h) => [h.id, h]));

import { useEffect, useRef, useState } from "react";
import { buildCaseSummary, poorlyExplained, usableSuggestions } from "../ai/caseSummary";
import type { AiOpinion } from "../ai/schema";
import type { Analysis, FindingState, Patient } from "../engine/types";
import { findingById } from "../kb";
import { pct } from "./format";

type State = { kind: "idle" } | { kind: "loading" } | { kind: "error"; message: string } | { kind: "done"; opinion: AiOpinion; asked: string };

interface Props {
  patient: Patient;
  analysis: Analysis;
  onAnswer(findingId: string, state: FindingState): void;
}

/** Asks Claude (via the local server) for rare or missed causes and which checklist findings to check next. */
export function AiAssist({ patient, analysis, onAnswer }: Props) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const summary = buildCaseSummary(patient, analysis);
  const summaryKey = JSON.stringify(summary);
  const weak = poorlyExplained(analysis);

  async function ask() {
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setState({ kind: "loading" });
    try {
      const res = await fetch("api/ai-assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: summaryKey,
        signal: ctrl.signal,
      });
      if (res.status === 404) throw new Error("AI assist needs the local server: run `npm run dev` or `npm run preview`.");
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `AI assist failed (HTTP ${res.status}).`);
      setState({ kind: "done", opinion: body as AiOpinion, asked: summaryKey });
    } catch (e) {
      if (ctrl.signal.aborted) return;
      setState({ kind: "error", message: (e as Error).message || "AI assist failed." });
    }
  }

  const suggestions = state.kind === "done" ? usableSuggestions(state.opinion, analysis.evidence) : [];

  return (
    <section className="card no-print ai-card">
      <div className="card-head">
        <h2>AI second opinion</h2>
        <span className="small muted">Rare and missed causes</span>
      </div>
      <div className="card-body">
        {weak && state.kind !== "done" && (
          <p className="ai-hint">
            The knowledge base explains this case poorly (top match {pct(analysis.results[0]?.probability ?? 0)}, other causes{" "}
            {pct(analysis.otherProbability)}). An AI review may surface rarer causes.
          </p>
        )}
        <div className="ai-actions">
          <button className={`btn ${weak ? "primary" : ""}`} onClick={ask} disabled={state.kind === "loading"}>
            {state.kind === "loading" ? "Reviewing… (up to a minute or two)" : state.kind === "done" ? "Ask again" : "Ask AI for rare causes"}
          </button>
          {state.kind === "loading" && (
            <button className="btn ghost sm" onClick={() => (abort.current?.abort(), setState({ kind: "idle" }))}>
              Cancel
            </button>
          )}
        </div>
        <p className="small muted">
          Sends age, sex, recorded findings (including any mental-health findings, such as thoughts of self-harm), history, vitals and
          the ranked list to Anthropic's Claude API. Never the name, notes, files or wellbeing records.
        </p>
        {state.kind === "error" && (
          <div className="alert caution" role="status">
            <span className="icon" aria-hidden>
              ℹ️
            </span>
            <span className="t">{state.message}</span>
          </div>
        )}
        {state.kind === "done" && (
          <div aria-live="polite">
            {state.asked !== summaryKey && <p className="ai-hint">Findings changed since this opinion. Ask again to update it.</p>}
            <p>{state.opinion.summary}</p>
            {state.opinion.considerations.map((c, i) => (
              <div key={`${i}-${c.name}`} className="ai-item">
                <div className="ai-name">
                  <b>{c.name}</b>
                  <span className={`pill ${c.urgency}`}>{c.urgency}</span>
                  <span className="pill neutral">{c.rarity}</span>
                  {!c.inKnowledgeBase && <span className="pill known">not in list</span>}
                </div>
                <div className="small">{c.reasoning}</div>
                {c.nextSteps.length > 0 && <div className="small muted">Next: {c.nextSteps.join("; ")}</div>}
              </div>
            ))}
            {suggestions.length > 0 && (
              <>
                <h4>AI suggests checking</h4>
                {suggestions.map((s) => (
                  <div key={s.findingId} className="q">
                    <span className="text">{findingById[s.findingId].question ?? findingById[s.findingId].label}</span>
                    <span className="acts">
                      <button className="btn sm" onClick={() => onAnswer(s.findingId, "present")}>
                        Yes
                      </button>
                      <button className="btn sm" onClick={() => onAnswer(s.findingId, "absent")}>
                        No
                      </button>
                    </span>
                    <span className="why">{s.why}</span>
                  </div>
                ))}
              </>
            )}
            {state.opinion.caveats && <p className="small muted">{state.opinion.caveats}</p>}
            <p className="small muted">AI output can be wrong. Verify before acting; the percentages above remain the model's estimate.</p>
          </div>
        )}
      </div>
    </section>
  );
}

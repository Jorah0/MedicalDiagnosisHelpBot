import { useState } from "react";
import type { Alert, Analysis, ConditionResult, FindingState, Patient, Question } from "../engine/types";
import { findingById, historyById } from "../kb";
import type { Dispatch } from "../state/store";
import { AiAssist } from "./AiAssist";
import { ALERT_ICONS, midSentence, pct } from "./format";
import { ReasoningDrawer } from "./ReasoningDrawer";

const SHOWN = 8;
const SHOWN_MAX = 25;

export function Results({ patient, analysis, dispatch }: { patient: Patient; analysis: Analysis; dispatch: Dispatch }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const answer = (findingId: string, state: FindingState) => dispatch({ type: "setFinding", id: patient.id, findingId, state });
  const hasInput = Object.keys(analysis.evidence).length > 0 || patient.history.length > 0;
  const rows = analysis.results.slice(0, showAll ? SHOWN_MAX : SHOWN);
  const open = analysis.results.find((r) => r.condition.id === selected);

  return (
    <div className="col results-col">
      <div className="print-only">
        <h2 style={{ margin: 0 }}>{patient.name}</h2>
        <div className="small">
          {patient.age !== undefined && `${patient.age} y`} {patient.sex} · Printed {new Date().toLocaleString()} · MediDx
          decision-support estimate, not a diagnosis.
        </div>
      </div>
      {analysis.alerts.length > 0 && <AlertList alerts={analysis.alerts} />}
      <section className="card">
        <div className="card-head">
          <h2>Differential diagnosis</h2>
          <span
            className="small muted"
            title="Each percentage is the estimated chance that this condition explains the presentation. All rows plus 'other' add up to 100%."
          >
            Probability of explaining presentation ⓘ
          </span>
        </div>
        {!hasInput && <div className="card-body small muted">Showing baseline likelihoods. Add symptoms, history or vitals to refine.</div>}
        <div>
          {rows.map((r, i) => (
            <DifferentialRow key={r.condition.id} r={r} rank={i + 1} selected={selected === r.condition.id} onClick={() => setSelected(r.condition.id)} />
          ))}
          <div className="other-row">
            <span>Other / not in knowledge base</span>
            <b style={{ fontFamily: "var(--mono)" }}>{pct(analysis.otherProbability)}</b>
          </div>
          {analysis.results.length > SHOWN && (
            <div style={{ padding: "0 14px 12px" }} className="no-print">
              <button className="btn ghost sm" onClick={() => setShowAll(!showAll)}>
                {showAll ? "Show fewer" : `Show more (${Math.min(SHOWN_MAX, analysis.results.length) - SHOWN})`}
              </button>
            </div>
          )}
        </div>
      </section>
      {analysis.screening.length > 0 && (
        <QuestionList
          title="Red-flag screen"
          subtitle="Rule dangerous causes in or out"
          questions={analysis.screening}
          onAnswer={answer}
          whyPrefix="Would point to"
        />
      )}
      {analysis.questions.length > 0 && (
        <QuestionList
          title="Ask next"
          subtitle="Ranked by expected information gain"
          questions={analysis.questions}
          onAnswer={answer}
          whyPrefix="Separates"
          showGain
        />
      )}
      {hasInput && <AiAssist patient={patient} analysis={analysis} onAnswer={answer} />}
      {analysis.explanations.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h2>Accounted for by known history</h2>
          </div>
          <div className="card-body small">
            {analysis.explanations.map((x) => (
              <div key={x.findingId} style={{ padding: "3px 0" }}>
                <b>{findingById[x.findingId]?.label}</b> may be due to known <b>{historyById[x.historyId]?.label}</b>
                <span className="muted">. Weight reduced {Math.round(x.strength * 100)}% for other routine causes (never for emergencies).</span>
              </div>
            ))}
          </div>
        </section>
      )}
      {open && <ReasoningDrawer r={open} analysis={analysis} onClose={() => setSelected(null)} onAnswer={answer} />}
    </div>
  );
}

export function AlertList({ alerts }: { alerts: Alert[] }) {
  return (
    <section aria-live="polite">
      {alerts.map((a) => (
        <div key={a.id} className={`alert ${a.level}`} role={a.level === "emergency" ? "alert" : undefined}>
          <span className="icon" aria-hidden>
            {ALERT_ICONS[a.level]}
          </span>
          <span className="t">{a.title}</span>
          <span className="a">{a.advice}</span>
          {a.because.length > 0 && <span className="b">Because: {a.because.join(", ")}</span>}
        </div>
      ))}
    </section>
  );
}

function CoverageMeter({ value }: { value: number }) {
  const filled = Math.round(value * 5);
  return (
    <span className="coverage" title={`${Math.round(value * 100)}% of this condition's key findings have been assessed`}>
      {Array.from({ length: 5 }, (_, i) => (
        <i key={i} className={i < filled ? "f" : ""} />
      ))}
    </span>
  );
}

function DifferentialRow({ r, rank, selected, onClick }: { r: ConditionResult; rank: number; selected: boolean; onClick(): void }) {
  const sev = r.condition.severity;
  const label = (id: string) => midSentence(findingById[id]?.label);
  return (
    <button className={`ddx-row ${selected ? "selected" : ""}`} onClick={onClick} aria-label={`${r.condition.name}, ${pct(r.probability)}. Show reasoning.`}>
      <span className="ddx-rank">{rank}</span>
      <span className="ddx-name">
        {r.condition.name}
        {sev !== "routine" && <span className={`pill ${sev}`}>{sev}</span>}
        {r.known && <span className="pill known">known diagnosis</span>}
        {r.condition.kind === "exacerbation" && <span className="pill neutral">flare-up</span>}
        {r.condition.kind === "drug-related" && <span className="pill neutral">medication-related</span>}
      </span>
      <span className="ddx-pct">{pct(r.probability)}</span>
      <span className={`ddx-bar ${sev}`}>
        <span style={{ width: `${Math.max(1, r.probability * 100)}%` }} />
      </span>
      <span className="ddx-sub">
        <span>
          Evidence assessed <CoverageMeter value={r.coverage} />
        </span>
        {r.supporting.length > 0 && <span>+ {r.supporting.slice(0, 2).map(label).join(", ")}</span>}
        {r.opposing.length > 0 && <span>− {r.opposing.slice(0, 1).map(label).join(", ")}</span>}
      </span>
    </button>
  );
}

interface QuestionListProps {
  title: string;
  subtitle: string;
  questions: Question[];
  onAnswer(findingId: string, state: FindingState): void;
  whyPrefix: string;
  showGain?: boolean;
}

/** Questions answerable inline with Yes / No. */
function QuestionList({ title, subtitle, questions, onAnswer, whyPrefix, showGain }: QuestionListProps) {
  const best = Math.max(...questions.map((q) => q.value));
  return (
    <section className="card no-print">
      <div className="card-head">
        <h2>{title}</h2>
        <span className="small muted">{subtitle}</span>
      </div>
      <div className="card-body" style={{ paddingTop: 2, paddingBottom: 2 }}>
        {questions.map((q) => (
          <div key={q.findingId} className="q">
            <span className="text">
              {q.measurement && (
                <span className="pill neutral" style={{ marginRight: 6 }}>
                  measure
                </span>
              )}
              {q.question}
            </span>
            <span className="acts">
              <button className="btn sm" onClick={() => onAnswer(q.findingId, "present")}>
                Yes
              </button>
              <button className="btn sm" onClick={() => onAnswer(q.findingId, "absent")}>
                No
              </button>
            </span>
            <span className="why">
              {showGain && <span className="gain" style={{ width: `${Math.max(6, (q.value / best) * 40)}px` }} />}
              {whyPrefix}: {q.affects.join(" · ")}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

import type { Analysis, ConditionResult, FindingState } from "../engine/types";
import { findingById } from "../kb";
import { oddsMult, pct } from "./format";

interface Props {
  r: ConditionResult;
  analysis: Analysis;
  onClose(): void;
  onAnswer(findingId: string, state: FindingState): void;
}

/** Explains one percentage: baseline, history and every finding's effect on the odds. */
export function ReasoningDrawer({ r, analysis, onClose, onAnswer }: Props) {
  const c = r.condition;
  const scale = Math.max(0.5, ...r.contributions.filter((x) => x.kind !== "prior").map((x) => Math.abs(x.log)));
  // Unasked findings that would most raise this condition if present.
  const confirmers = Object.entries(c.findings)
    .filter(([id]) => !analysis.evidence[id] && findingById[id] && findingById[id].group !== "duration")
    .map(([id, p]) => ({ id, lr: p / findingById[id].baseRate }))
    .sort((a, b) => b.lr - a.lr)
    .slice(0, 6);

  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} />
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`${c.name} reasoning`}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
        tabIndex={-1}
        ref={(el) => el?.focus()}
      >
        <header>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div className="chips">
              <span className={`pill ${c.severity}`}>{c.severity}</span>
              {r.known && <span className="pill known">known diagnosis</span>}
              <span className="pill neutral">{c.kind}</span>
              {c.shared && <span className="pill neutral">can be {c.shared}</span>}
            </div>
            <button className="btn ghost" onClick={onClose} aria-label="Close">
              ✕
            </button>
          </div>
          <h3>{c.name}</h3>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
            <span className="big-pct">{pct(r.probability)}</span>
            <span className="muted small">estimated probability · evidence assessed {Math.round(r.coverage * 100)}%</span>
          </div>
        </header>
        <div className="body">
          <p style={{ marginTop: 0 }}>{c.summary}</p>
          <h4>Why this estimate</h4>
          <div className="wf">
            {r.contributions.map((x, i) =>
              x.kind === "prior" ? (
                <div key={i} style={{ display: "contents" }}>
                  <div className="lbl">
                    <b>{x.label}</b>
                  </div>
                  <div className="track">
                    <div className="bar base" style={{ width: 2 }} />
                  </div>
                  <div className="mult">start</div>
                  <div className="sep" />
                </div>
              ) : (
                <div key={i} style={{ display: "contents" }}>
                  <div className="lbl">
                    {x.label}
                    {x.note && <small>{x.note}</small>}
                  </div>
                  <div className="track">
                    {x.log !== 0 && <div className={`bar ${x.log > 0 ? "up" : "down"}`} style={{ width: `${(Math.abs(x.log) / scale) * 50}%` }} />}
                  </div>
                  <div className="mult">{x.log === 0 ? "—" : oddsMult(x.log)}</div>
                </div>
              ),
            )}
          </div>
          <p className="small muted">
            Bars show how much each item multiplies the odds for this condition compared with other causes. Correlated findings are partly
            discounted, and all evidence is tempered to avoid over-confidence.
          </p>
          {confirmers.length > 0 && (
            <>
              <h4>Would help confirm</h4>
              {confirmers.map(({ id, lr }) => (
                <div key={id} className="q">
                  <span className="text">{findingById[id].question ?? findingById[id].label}</span>
                  <span className="acts">
                    <button className="btn sm" onClick={() => onAnswer(id, "present")}>
                      Yes
                    </button>
                    <button className="btn sm" onClick={() => onAnswer(id, "absent")}>
                      No
                    </button>
                  </span>
                  <span className="why">
                    {lr >= 1 ? `${lr.toFixed(1)}× more common with ${c.name.split(" (")[0].toLowerCase()}` : "Usually absent with this condition"}
                  </span>
                </div>
              ))}
            </>
          )}
          <h4>Suggested next steps</h4>
          <ul className="steps">
            {c.nextSteps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <p className="small muted" style={{ marginTop: 16 }}>
            Educational guidance from an illustrative knowledge base. Follow local clinical protocols.
          </p>
        </div>
      </aside>
    </>
  );
}

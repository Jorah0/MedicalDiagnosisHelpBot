import { useState, type KeyboardEvent, type ReactElement } from "react";
import { findingApplies } from "../engine/evidence";
import { linkedConditions } from "../engine/regions";
import type { Analysis, FindingState, Patient } from "../engine/types";
import { findingById } from "../kb";
import { BODY_REGIONS, type BodyRegion } from "../kb/bodymap";
import type { Dispatch } from "../state/store";
import { midSentence, pct } from "./format";
import { TriToggle } from "./TriToggle";

type View = "front" | "back";

/** SVG shapes per view (viewBox 0 0 200 440). Front view: the patient's right is on the viewer's left. */
const SHAPES: Record<View, [string, ReactElement][]> = {
  front: [
    ["arms", <path d="M60 86 L44 92 L26 200 L18 262 L32 264 L42 204 L58 120 Z" />],
    ["arms", <path d="M140 86 L156 92 L174 200 L182 262 L168 264 L158 204 L142 120 Z" />],
    ["legs", <path d="M70 268 L98 268 L96 430 L76 430 Z" />],
    ["legs", <path d="M102 268 L130 268 L124 430 L104 430 Z" />],
    ["head", <ellipse cx="100" cy="36" rx="24" ry="28" />],
    ["face", <ellipse cx="100" cy="42" rx="13" ry="14" />],
    ["ears", <ellipse cx="74" cy="40" rx="4" ry="8" />],
    ["ears", <ellipse cx="126" cy="40" rx="4" ry="8" />],
    ["throat", <rect x="90" y="63" width="20" height="17" rx="4" />],
    ["chest", <path d="M60 84 Q100 74 140 84 L138 150 L62 150 Z" />],
    ["ruq", <rect x="62" y="150" width="25" height="32" />],
    ["epigastric", <rect x="87" y="150" width="26" height="32" />],
    ["luq", <rect x="113" y="150" width="25" height="32" />],
    ["central", <rect x="62" y="182" width="76" height="26" />],
    ["rlq", <rect x="62" y="208" width="25" height="30" />],
    ["suprapubic", <rect x="87" y="208" width="26" height="30" />],
    ["llq", <rect x="113" y="208" width="25" height="30" />],
    ["pelvis", <path d="M62 238 L138 238 L130 268 L70 268 Z" />],
  ],
  back: [
    ["arms", <path d="M60 86 L44 92 L26 200 L18 262 L32 264 L42 204 L58 120 Z" />],
    ["arms", <path d="M140 86 L156 92 L174 200 L182 262 L168 264 L158 204 L142 120 Z" />],
    ["legs", <path d="M70 268 L98 268 L96 430 L76 430 Z" />],
    ["legs", <path d="M102 268 L130 268 L124 430 L104 430 Z" />],
    ["head", <ellipse cx="100" cy="36" rx="24" ry="28" />],
    ["back_neck", <rect x="90" y="63" width="20" height="17" rx="4" />],
    ["upper_back", <path d="M60 84 Q100 74 140 84 L138 160 L62 160 Z" />],
    ["flanks", <rect x="62" y="160" width="20" height="50" />],
    ["flanks", <rect x="118" y="160" width="20" height="50" />],
    ["lower_back", <path d="M82 160 L118 160 L118 210 L138 210 L138 238 L130 268 L70 268 L62 238 L62 210 L82 210 Z" />],
  ],
};

const LINKED_SHOWN = 6;

interface Props {
  patient: Patient;
  analysis: Analysis;
  dispatch: Dispatch;
}

/** Click an area of the body to record what's wrong there and see the causes linked to it. */
export function BodyMap({ patient, analysis, dispatch }: Props) {
  const [view, setView] = useState<View>("front");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const region = BODY_REGIONS.find((r) => r.id === selectedId);

  // Sex-specific findings are hidden for the other sex, unless already recorded (so they can still be cleared).
  const relevant = (r: BodyRegion) => r.findings.filter((f) => findingApplies(findingById[f], patient.sex) || patient.findings[f] !== undefined);
  const hasPresent = (r: BodyRegion) => r.findings.some((f) => analysis.evidence[f]?.state === "present");

  const select = (id: string) => setSelectedId(id === selectedId ? null : id);
  const onKey = (e: KeyboardEvent, id: string) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      select(id);
    }
  };

  const seen = new Set<string>();
  const shapes = SHAPES[view].map(([id, shape], i) => {
    const r = BODY_REGIONS.find((x) => x.id === id)!;
    const first = !seen.has(id);
    seen.add(id);
    const cls = ["region", hasPresent(r) ? "has" : "", selectedId === id ? "selected" : ""].join(" ");
    // Shapes of one region (both arms) share one tab stop; the rest are mouse targets only.
    const a11y = first
      ? { role: "button", tabIndex: 0, "aria-pressed": selectedId === id, "aria-label": `${r.label}${hasPresent(r) ? ", has findings" : ""}` }
      : { "aria-hidden": true };
    return (
      <g key={`${id}-${i}`} className={cls} onClick={() => select(id)} onKeyDown={(e) => onKey(e, id)} {...a11y}>
        <title>{r.label}</title>
        {shape}
      </g>
    );
  });

  return (
    <section className="card bodymap">
      <div className="card-head">
        <h2>Body map</h2>
        <span className="chips" role="group" aria-label="Body view">
          {(["front", "back"] as View[]).map((v) => (
            <button key={v} className={`chip ${view === v ? "on" : ""}`} aria-pressed={view === v} onClick={() => setView(v)}>
              {v === "front" ? "Front" : "Back"}
            </button>
          ))}
        </span>
      </div>
      <div className="card-body bodymap-body">
        <svg className="figure" viewBox="0 0 200 440" role="group" aria-label={`Body, ${view} view`}>
          <text x="6" y="14" className="side">
            {view === "front" ? "R" : "L"}
          </text>
          <text x="186" y="14" className="side">
            {view === "front" ? "L" : "R"}
          </text>
          {shapes}
        </svg>
        <div className="region-panel">
          <div className="chips" role="group" aria-label="Body areas">
            {BODY_REGIONS.filter((r) => r.view === "chip" || r.view === "both" || r.view === view).map((r) => (
              <button
                key={r.id}
                className={`chip ${selectedId === r.id ? "on" : ""} ${hasPresent(r) ? "has" : ""}`}
                aria-pressed={selectedId === r.id}
                onClick={() => select(r.id)}
              >
                {r.label}
              </button>
            ))}
          </div>
          {region ? (
            <RegionDetail region={region} findingIds={relevant(region)} patient={patient} analysis={analysis} dispatch={dispatch} />
          ) : (
            <div className="muted small">Click an area of the body, or pick one above, to record what's wrong there.</div>
          )}
        </div>
      </div>
    </section>
  );
}

function RegionDetail({ region, findingIds, patient, analysis, dispatch }: Props & { region: BodyRegion; findingIds: string[] }) {
  const set = (findingId: string, state: FindingState | null) => dispatch({ type: "setFinding", id: patient.id, findingId, state });
  const marked = region.primary.length > 0 && region.primary.every((f) => patient.findings[f] === "present");
  const linked = linkedConditions(analysis.results, findingIds, findingById).slice(0, LINKED_SHOWN);

  return (
    <div className="region-detail">
      <div className="region-title">
        <h3>{region.label}</h3>
        {region.primary.length > 0 &&
          (marked ? (
            <button className="btn sm" onClick={() => region.primary.forEach((f) => set(f, null))}>
              ✓ Problem recorded · undo
            </button>
          ) : (
            <button
              className="btn primary sm"
              onClick={() =>
                dispatch({ type: "setFindings", id: patient.id, findings: Object.fromEntries(region.primary.map((f) => [f, "present" as const])) })
              }
            >
              Problem here
            </button>
          ))}
      </div>
      {findingIds.map((f) => (
        <div key={f} className="finding-row">
          <div className="label">{findingById[f].label}</div>
          <TriToggle value={patient.findings[f]} onChange={(v) => set(f, v)} label={findingById[f].label} />
        </div>
      ))}
      <h4>Likely causes linked to this area</h4>
      {linked.length === 0 ? (
        <div className="muted small">No condition in the knowledge base is tied to this area.</div>
      ) : (
        <ul className="linked">
          {linked.map(({ result, via }) => (
            <li key={result.condition.id}>
              <span className="name">
                {result.condition.name}
                {result.condition.severity !== "routine" && <span className={`pill ${result.condition.severity}`}>{result.condition.severity}</span>}
              </span>
              <b className="p">{pct(result.probability)}</b>
              <span className="via small muted">via {via.map((f) => midSentence(findingById[f].label)).join(", ")}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="small muted">
        Approximate: probabilities use everything recorded for this person, limited here to conditions tied to this area.
      </p>
    </div>
  );
}

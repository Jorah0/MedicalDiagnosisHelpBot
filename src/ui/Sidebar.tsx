import type { Analysis, Patient } from "../engine/types";
import type { AppState, Dispatch } from "../state/store";
import { initials, worstAlert } from "./format";

const ellipsis = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } as const;

export function Sidebar({ state, analyses, dispatch }: { state: AppState; analyses: Record<string, Analysis>; dispatch: Dispatch }) {
  const ungrouped = state.patients.filter((p) => !p.groupId || !state.households.some((h) => h.id === p.groupId));

  const personItem = (p: Patient) => {
    const a = analyses[p.id];
    const level = worstAlert(a);
    const lead = a?.results[0];
    const details = [p.age !== undefined ? `${p.age}y` : null, p.sex?.[0].toUpperCase()].filter(Boolean).join(" · ") || "No details";
    const leadName = lead && Object.keys(a.evidence).length > 0 ? ` · ${lead.condition.name.split(" (")[0].split(" / ")[0]}` : "";
    return (
      <button
        key={p.id}
        className={`nav-item ${state.selectedId === p.id && !state.householdView ? "active" : ""}`}
        onClick={() => dispatch({ type: "select", id: p.id })}
      >
        <span className="avatar">{initials(p.name)}</span>
        <span style={{ minWidth: 0 }}>
          <div style={ellipsis}>{p.name}</div>
          <div className="meta" style={ellipsis}>
            {details}
            {leadName}
          </div>
        </span>
        {level && <span className={`dot ${level}`} title={`${level} alert`} />}
      </button>
    );
  };

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark">✚</span>
        <span>
          MediDx<small>Differential diagnosis workbench</small>
        </span>
      </div>
      <div className="app-switch" role="group" aria-label="Application">
        {(
          [
            ["dx", "Diagnosis"],
            ["mind", "Wellbeing"],
          ] as const
        ).map(([mode, label]) => (
          <button key={mode} aria-pressed={(state.mode ?? "dx") === mode} onClick={() => dispatch({ type: "setMode", mode })}>
            {label}
          </button>
        ))}
      </div>
      <div className="nav-section">
        <div className="nav-label">
          People
          <button title="Add person" aria-label="Add person" onClick={() => dispatch({ type: "addPatient" })}>
            ＋
          </button>
        </div>
        {ungrouped.map(personItem)}
        <div className="nav-label" style={{ marginTop: 10 }}>
          Households / groups
          <button
            title="Add household"
            aria-label="Add household"
            onClick={() => dispatch({ type: "addHousehold", name: `Household ${state.households.length + 1}` })}
          >
            ＋
          </button>
        </div>
        {state.households.map((h) => {
          const members = state.patients.filter((p) => p.groupId === h.id);
          return (
            <div key={h.id} style={{ marginBottom: 6 }}>
              <button
                className={`nav-item ${state.householdView === h.id ? "active" : ""}`}
                onClick={() => dispatch({ type: "showHousehold", id: h.id })}
              >
                <span className="avatar" style={{ background: "#2a2f5a" }}>
                  ⌂
                </span>
                <span>
                  <div>{h.name}</div>
                  <div className="meta" style={ellipsis}>
                    {members.length} member{members.length === 1 ? "" : "s"} · cluster view
                  </div>
                </span>
              </button>
              <div style={{ paddingLeft: 14 }}>{members.map(personItem)}</div>
            </div>
          );
        })}
        {!state.households.length && (
          <div className="meta" style={{ padding: "0 8px", fontSize: 12, color: "var(--nav-muted)" }}>
            Group people who share a home, meal or workplace to detect shared causes.
          </div>
        )}
      </div>
      <div className="nav-footer">Decision support only. Not a diagnosis.</div>
    </aside>
  );
}

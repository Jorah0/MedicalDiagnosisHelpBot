import type { HouseholdResult } from "../engine/household";
import type { Patient } from "../engine/types";
import type { AppState, Dispatch, Household } from "../state/store";
import { pct } from "./format";
import { AlertList } from "./Results";

/** Heat-map cell colour: brand colour scaled by probability. */
function heat(p: number) {
  const t = Math.min(1, p * 1.4);
  return {
    background: `color-mix(in srgb, var(--brand) ${Math.round(t * 85)}%, var(--surface-2))`,
    color: t > 0.5 ? "var(--brand-ink)" : "var(--text)",
  };
}

interface Props {
  household: Household;
  members: Patient[];
  result?: HouseholdResult;
  state: AppState;
  dispatch: Dispatch;
}

/** Cluster view: shared-cause signals and a member-by-condition comparison. */
export function HouseholdView({ household, members, result, state, dispatch }: Props) {
  const others = state.patients.filter((p) => p.groupId !== household.id);
  const rowIds = [...new Set(members.flatMap((m) => result?.analyses[m.id]?.results.slice(0, 3).map((r) => r.condition.id) ?? []))];
  const conditionName = (id: string) => result?.analyses[members[0]?.id]?.results.find((r) => r.condition.id === id)?.condition.name ?? id;
  const prob = (patientId: string, conditionId: string) =>
    result?.analyses[patientId]?.results.find((r) => r.condition.id === conditionId)?.probability ?? 0;

  return (
    <div className="col" style={{ padding: 16, maxWidth: 1100 }}>
      <div className="card">
        <div className="card-body" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <select
            className="btn mobile-only"
            aria-label="Switch person"
            value=""
            onChange={(e) => e.target.value && dispatch({ type: "select", id: e.target.value })}
          >
            <option value="">← People…</option>
            {state.patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            className="title"
            style={{
              fontSize: 18,
              fontWeight: 650,
              border: "1px solid var(--border)",
              borderRadius: 6,
              padding: "4px 8px",
              background: "var(--surface-2)",
            }}
            value={household.name}
            aria-label="Household name"
            onChange={(e) => dispatch({ type: "renameHousehold", id: household.id, name: e.target.value })}
          />
          <span className="muted small">
            Shared-cause analysis across {members.length} member{members.length === 1 ? "" : "s"}
          </span>
          <span style={{ flex: 1 }} />
          <button className="btn" onClick={() => dispatch({ type: "addPatient", householdId: household.id })}>
            + New member
          </button>
          {others.length > 0 && (
            <select
              className="btn"
              value=""
              aria-label="Add existing person"
              onChange={(e) => e.target.value && dispatch({ type: "updatePatient", id: e.target.value, patch: { groupId: household.id } })}
            >
              <option value="">+ Add existing person…</option>
              {others.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          <button className="btn ghost danger" onClick={() => dispatch({ type: "removeHousehold", id: household.id })}>
            Delete group
          </button>
        </div>
      </div>
      {members.length < 2 && (
        <div className="card">
          <div className="empty">
            Add at least two people to look for shared causes (contagion, a common meal, or an environmental exposure such as carbon
            monoxide).
          </div>
        </div>
      )}
      {result && result.alerts.length > 0 && <AlertList alerts={result.alerts} />}
      {result && result.signals.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h2>Shared-cause signals</h2>
            <span className="small muted">Conditions that can spread or share a source</span>
          </div>
          <div className="card-body">
            {result.signals.map((s) => (
              <div
                key={s.conditionId}
                style={{ display: "flex", gap: 12, alignItems: "center", padding: "8px 0", borderBottom: "1px solid var(--border)" }}
              >
                <span className={`pill ${s.severity}`}>{s.shared}</span>
                <b style={{ flex: 1 }}>{s.conditionName}</b>
                <span className="small muted">
                  {s.affected} of {s.members.length} likely affected
                </span>
                {s.members.map((m) => (
                  <span key={m.patientId} className="heat" style={heat(m.probability)} title={m.name}>
                    {pct(m.probability)}
                  </span>
                ))}
              </div>
            ))}
          </div>
        </section>
      )}
      {members.length > 0 && result && (
        <section className="card">
          <div className="card-head">
            <h2>Member comparison</h2>
            <span className="small muted">Household-adjusted probabilities</span>
          </div>
          <div className="card-body" style={{ overflowX: "auto" }}>
            <table className="matrix">
              <thead>
                <tr>
                  <th>Condition</th>
                  {members.map((m) => (
                    <th key={m.id}>
                      <button className="btn ghost sm" onClick={() => dispatch({ type: "select", id: m.id })}>
                        {m.name}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rowIds.map((cid) => (
                  <tr key={cid}>
                    <td>{conditionName(cid)}</td>
                    {members.map((m) => (
                      <td key={m.id}>
                        <span className="heat" style={heat(prob(m.id, cid))}>
                          {pct(prob(m.id, cid))}
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

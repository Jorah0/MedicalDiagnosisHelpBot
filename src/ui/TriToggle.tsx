import type { FindingState } from "../engine/types";

/** Yes / No toggle; pressing the active side clears the answer. */
export function TriToggle({ value, onChange, label }: { value?: FindingState; onChange(v: FindingState | null): void; label: string }) {
  return (
    <span className="tri" role="group" aria-label={label}>
      <button className={`yes ${value === "present" ? "on" : ""}`} aria-pressed={value === "present"} onClick={() => onChange(value === "present" ? null : "present")}>
        Yes
      </button>
      <button className={`no ${value === "absent" ? "on" : ""}`} aria-pressed={value === "absent"} onClick={() => onChange(value === "absent" ? null : "absent")}>
        No
      </button>
    </span>
  );
}

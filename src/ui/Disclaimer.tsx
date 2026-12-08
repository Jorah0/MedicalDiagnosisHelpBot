import { useState } from "react";

// Bump when the wording changes materially, so everyone sees it once more.
const KEY = "medidx.disclaimer.v2";

/** Safety notice shown until acknowledged once in this browser. */
export function Disclaimer() {
  const [accepted, setAccepted] = useState(() => {
    try {
      return localStorage.getItem(KEY) === "yes";
    } catch {
      return false;
    }
  });
  if (accepted) return null;
  return (
    <div className="gate" role="dialog" aria-modal="true" aria-labelledby="gate-title">
      <div className="card">
        <h1 id="gate-title">Before you start</h1>
        <p className="muted">
          MediDx is a <b>clinical decision-support prototype</b>. It is not a medical device and does not provide a diagnosis.
        </p>
        <ul>
          <li>
            Percentages are <b>model estimates</b> from an illustrative, unvalidated knowledge base. They help organise thinking.
            They are not test results.
          </li>
          <li>Always use clinical judgement. A qualified clinician must make or confirm any diagnosis.</li>
          <li>
            If someone may be having an emergency, <b>call your local emergency number now</b>. Don't wait for this tool.
          </li>
          <li>Data stays in this browser. Don't enter identifiable patient data on shared devices.</li>
          <li>
            Imported medical files are <b>encrypted</b> with your passphrase (AES-256-GCM). A forgotten passphrase can't be recovered.
          </li>
          <li>
            <b>AI second opinion</b> is optional. When you use it, age, sex, findings, history and vitals (never the name, notes or files)
            are sent to Anthropic's Claude API. AI output can be wrong.
          </li>
        </ul>
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}>
          <button
            className="btn primary"
            onClick={() => {
              try {
                localStorage.setItem(KEY, "yes");
              } catch {
                // Storage blocked: the notice will show again next visit.
              }
              setAccepted(true);
            }}
          >
            I understand
          </button>
        </div>
      </div>
    </div>
  );
}

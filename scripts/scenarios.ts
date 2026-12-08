// Prints how each calibration case comes out. Run after any change to the medical data: `npm run scenarios`.
import { analyzeHousehold } from "../src/engine/household";
import { analyzer } from "../src/kb";
import { demoState } from "../src/state/demo";
import { pct } from "../src/ui/format";
import { cases } from "./cases";

let failures = 0;
for (const c of cases) {
  const a = analyzer.analyze(c.patient);
  const ok =
    a.results[0].condition.id === c.top &&
    (c.alerts ?? []).every((id) => a.alerts.some((x) => x.id === id)) &&
    (c.screens ?? []).every((id) => a.screening.some((q) => q.findingId === id));
  if (!ok) failures++;
  console.log(`\n${ok ? "PASS" : "FAIL"}  ${c.title}  (expected top: ${c.top})`);
  for (const r of a.results.slice(0, 5)) console.log(`   ${pct(r.probability).padStart(5)}  ${r.condition.name}`);
  console.log(`   ${pct(a.otherProbability).padStart(5)}  Other / not in knowledge base`);
  if (a.alerts.length) console.log(`   alerts:    ${a.alerts.map((x) => `[${x.level}] ${x.title}`).join("; ")}`);
  if (a.screening.length) console.log(`   screen:    ${a.screening.slice(0, 3).map((q) => q.findingId).join(", ")}`);
  if (a.questions.length) console.log(`   ask next:  ${a.questions.slice(0, 3).map((q) => q.findingId).join(", ")}`);
}

const family = demoState().patients.filter((p) => p.groupId);
const h = analyzeHousehold(analyzer, family);
console.log(`\nHousehold demo (${family.length} members)`);
for (const s of h.signals) console.log(`   ${s.conditionName}: ${s.members.map((m) => `${m.name} ${pct(m.probability)}`).join(", ")}`);
for (const x of h.alerts) console.log(`   alert: [${x.level}] ${x.title}`);

console.log(`\n${cases.length - failures}/${cases.length} cases as expected`);
if (failures) throw new Error(`${failures} calibration case(s) changed`);

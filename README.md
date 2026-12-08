# MediDx — differential-diagnosis workbench

Enter a person's symptoms, existing diagnoses, medications and vital signs. MediDx ranks about 60 possible conditions by
probability, flags emergencies, and suggests the questions that would most sharpen the ranking. A household view compares
several people to spot shared causes such as carbon monoxide or a bad meal.

> **Not a medical device.** The medical numbers are illustrative estimates and have not been validated. Clinicians must
> review and calibrate them against real cases before any real use. Use on real patients may be regulated (for example
> by the FDA in the US or under EU medical-device rules).

## Run it

```sh
npm install
npm run dev        # http://localhost:5173
npm run verify     # type-check + tests + production build
npm run scenarios  # how the calibration cases come out
```

Data stays in the browser. **Back up** downloads one file with the records plus the encrypted vault (files and
wellbeing records, still encrypted). Restoring it in an empty browser brings everything back; the vault passphrase
still unlocks it. **Restore** is all-or-nothing:

- Into the same vault, it merges.
- It refuses a backup from a different vault without changing anything.
- Older records-only exports still import.

Clearing the browser's site data deletes everything, so keep backups.

## Features beyond the differential

- **Body map** (first intake tab): click an area on the front or back figure, or pick it from the list. "Problem here"
  records that area's main finding (e.g. lower right abdomen → right lower abdominal pain). The panel then shows that
  area's findings and the conditions tied to it (likelihood ratio ≥ 2), with their current probability.
- **AI second opinion** (results column): asks Claude (`claude-opus-5-5`, structured output) for rare or missed causes
  and for checklist findings worth asking next, which can be answered inline and feed back into the model. It's
  highlighted when the knowledge base explains a case poorly. Only a de-identified summary is sent: age, sex,
  findings, history, vitals and the ranked list, never the name, notes or files. The server rejects anything else.
- **Encrypted medical files** (Files tab): import PDFs, images and documents per person. They're encrypted in the
  browser with AES-256-GCM, using a key derived from your passphrase (PBKDF2-SHA-256, 600,000 iterations). File
  names are encrypted too. The key lives only in memory and locks after 15 minutes idle. **A forgotten passphrase
  can't be recovered.**
- **Wellbeing app** (sidebar switch): a psychology tracker and event helper for the same people, stored in the same
  encrypted vault.
  - Daily check-ins (mood, anxiety, energy, sleep, note) with a trend chart.
  - PHQ-9 and GAD-7, auto-scored into the standard bands. A self-harm answer always raises a safety alert, and answers
    can be added to the diagnosis findings.
  - A life-events log showing mood after each kind of event.
  - Appointments and daily medication times. While the app is open and the vault unlocked, reminders show in the app,
    and optionally as desktop notifications when MediDx is in a background tab. Notifications show only the kind of
    item and the time, never names or titles. Daily times follow the local clock across daylight-saving changes.
  - Coping tools: box breathing, 5-4-3-2-1 grounding, a personal safety plan, and a crisis line.

### Setting up AI assist

The AI endpoint runs inside `npm run dev` / `npm run preview` on your machine, so credentials never reach the browser:

```sh
ant auth login   # or set ANTHROPIC_API_KEY, then restart the dev server
```

Without credentials the card says so. The endpoint answers only requests from the same machine. A static
`npm run build` has no AI assist.

## How the percentages work

The engine is a transparent naive-Bayes model. Every percentage can be traced in the UI: click a condition.

- **Prior** × age and sex multipliers × history risk factors (stacked risks are discounted).
- **Findings** multiply the odds by their likelihood ratio, `P(finding | condition) / P(finding)`. A ratio is clamped
  to 0.04–25. Correlated findings in the same group count less, and all finding evidence is tempered (×0.75) to avoid
  over-confidence. A present finding the condition doesn't list counts mildly against it.
- **Normalisation:** all conditions plus an "Other / not in knowledge base" bucket sum to 100%.
- **Existing diagnoses:** they change risk, enable flare-ups (`requires`, e.g. a COPD flare needs COPD), and can
  *explain away* symptoms (known COPD accounts for chronic cough). For safety, explaining away never applies to
  emergencies.
- **Medications:** drug side effects are conditions of their own (e.g. ACE-inhibitor cough). Some drugs *mask*
  findings: on a beta-blocker, a normal pulse is ignored rather than counted against a condition.
- **Red flags** (`src/kb/redflags.ts`) are rules that fire regardless of the percentages. "Don't miss" alerts are added
  for emergent conditions at 5% or more.
- **Ask next** ranks unanswered findings by expected information gain over the whole differential. The **Red-flag
  screen** asks the questions that would rule dangerous causes in or out.
- **Household:** each member's symptom fit for contagious, food-borne and environmental conditions feeds into the
  others' estimates, with stronger links for environmental causes.

## Layout

```text
src/engine/   pure TypeScript, no UI: types, evidence, score, questions, analyzer, household, regions, validate
src/kb/       medical data: conditions, findings, history, red-flag rules, body-map regions
src/ai/       de-identified case summary and the request/response schemas for AI assist
src/vault/    encryption (Web Crypto) and the encrypted IndexedDB store, plus the in-memory key session
src/psych/    wellbeing model: PHQ-9 / GAD-7 scoring, events vs mood, reminders
src/state/    app state (reducer + localStorage) and demo cases
src/ui/       React components (src/ui/mind/ is the wellbeing app); styles.css holds the design tokens
server/       the AI assist endpoint (Vite dev/preview plugin calling the Claude API)
scripts/      calibration cases and the scenarios report
```

## Privacy

- Patient records live in this browser. Files and wellbeing records are encrypted at rest in IndexedDB, and filed
  under a passphrase-derived tag (HMAC), so storage doesn't reveal whose data is whose.
- The diagnosis record itself (names, findings) is **not** encrypted. Adding questionnaire answers to it is an
  explicit step, and the app says so.
- Each encrypted record is bound to its storage slot (AES-GCM additional data). Moved under another person by a
  tampered backup or disk edit, it fails to decrypt instead of showing as theirs.
- Restore asks before replacing anything and offers to back up the current data first. It refuses settings that would
  weaken or freeze unlocking.
- Crisis help, breathing and grounding never need the passphrase. The red-flag screen is never filtered by the
  recorded sex; only routine questions are.
- Locking the vault (manually, after 15 minutes idle, or by leaving the page) closes tabs showing decrypted files.
- Files that could run script (SVG, HTML, XML…) are only ever downloaded, never opened inside the app.
- The AI request contains only knowledge-base vocabulary, so free text can't reach the prompt.
- `.gitignore` keeps secrets (`.env*`), exported patient JSON (`medidx-*.json`), upload folders and browser-test
  artifacts (`.playwright-mcp/`) out of git. Check `git status` before any commit.

The engine doesn't depend on the UI, so the interface can be redesigned freely. Colours, fonts and spacing are CSS
variables at the top of `src/ui/styles.css`.

## Adding or changing medical data

1. Add the condition to `src/kb/conditions.ts`, with `prior`, finding probabilities and `nextSteps`, plus any
   `riskFactors`, `ageBands`, `sex` or `requires`. Add any new findings to `findings.ts` (with a realistic `baseRate`)
   and any new history items to `history.ts`.
2. `npm test` runs the validator, which rejects unknown ids and out-of-range numbers.
3. Add a case to `scripts/cases.ts` and run `npm run scenarios` to check the ranking still makes clinical sense.

## Roadmap

- Clinician review and calibration of priors and likelihoods against real case data.
- Severity-graded findings (e.g. fever height) instead of yes/no only.
- Lab results and test outcomes as evidence.
- Localisation of the units, crisis numbers and emergency advice.

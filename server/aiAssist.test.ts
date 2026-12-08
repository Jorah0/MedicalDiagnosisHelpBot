import { EventEmitter } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";
import { buildCaseSummary } from "../src/ai/caseSummary";
import type { AiOpinion } from "../src/ai/schema";
import { analyzer } from "../src/kb";
import { demoState } from "../src/state/demo";
import { AiUnavailableError, buildUserPrompt, createAiHandler } from "./aiAssist";

const walter = demoState().patients[0];
const summary = buildCaseSummary(walter, analyzer.analyze(walter));
const opinion: AiOpinion = {
  summary: "COPD flare is likely; consider PE.",
  considerations: [
    { name: "Pulmonary embolism", rarity: "uncommon", urgency: "emergent", inKnowledgeBase: true, reasoning: "r", supportingFindings: [], nextSteps: ["CTPA"] },
  ],
  suggestedFindings: [{ findingId: "calf_pain", why: "DVT source" }],
  caveats: "",
};

/** Minimal request/response doubles for a Connect-style handler. */
function call(handler: ReturnType<typeof createAiHandler>, method: string, body?: string, headers: Record<string, string> = { "content-type": "application/json" }) {
  const req = Object.assign(new EventEmitter(), { method, headers }) as unknown as IncomingMessage;
  let status = 0;
  const done = new Promise<{ status: number; json: any }>((resolve) => {
    const res = {
      set statusCode(v: number) {
        status = v;
      },
      setHeader() {},
      end(chunk?: string) {
        resolve({ status, json: chunk ? JSON.parse(chunk) : null });
      },
    } as unknown as ServerResponse;
    void handler(req, res);
  });
  if (body !== undefined) (req as unknown as EventEmitter).emit("data", Buffer.from(body));
  (req as unknown as EventEmitter).emit("end");
  return done;
}

describe("AI assist endpoint", () => {
  const ok = createAiHandler(async () => opinion);

  it("returns the structured opinion for a valid case", async () => {
    const r = await call(ok, "POST", JSON.stringify(summary));
    expect(r.status).toBe(200);
    expect(r.json.considerations[0].name).toBe("Pulmonary embolism");
  });

  it("rejects other methods", async () => {
    expect((await call(ok, "GET")).status).toBe(405);
  });

  it("rejects malformed or identifying payloads", async () => {
    expect((await call(ok, "POST", "not json")).status).toBe(400);
    expect((await call(ok, "POST", JSON.stringify({ ...summary, name: "Walter" }))).status).toBe(400);
  });

  it("rejects oversized bodies", async () => {
    expect((await call(ok, "POST", "x".repeat(70_000))).status).toBe(413);
  });

  it("reports missing credentials clearly", async () => {
    const failing = createAiHandler(async () => {
      throw new AiUnavailableError("no credentials");
    });
    const r = await call(failing, "POST", JSON.stringify(summary));
    expect(r.status).toBe(503);
    expect(r.json.error).toMatch(/no credentials/);
  });

  it("hides unexpected internal errors", async () => {
    const failing = createAiHandler(async () => {
      throw new Error("secret stack detail");
    });
    const r = await call(failing, "POST", JSON.stringify(summary));
    expect(r.status).toBe(502);
    expect(r.json.error).not.toMatch(/secret/);
  });
});

describe("prompt", () => {
  it("includes the case but no identifiers", () => {
    const p = buildUserPrompt(summary);
    expect(p).toContain("Wheezing");
    expect(p).toContain("COPD exacerbation");
    expect(p).not.toContain("Walter");
  });

  it("turns alert ids back into the knowledge base's own titles", () => {
    const p = buildUserPrompt({ ...summary, alerts: ["hypoxia", "dontmiss_pulmonary_embolism", "household_co"] });
    expect(p).toContain("Low oxygen saturation");
    expect(p).toContain("Pulmonary embolism");
    expect(p).toMatch(/carbon monoxide/i);
  });
});

describe("request guard", () => {
  const ok = createAiHandler(async () => opinion);

  it("requires a JSON content type, so a cross-site form post can't spend credits", async () => {
    const r = await call(ok, "POST", JSON.stringify(summary), { "content-type": "text/plain" });
    expect(r.status).toBe(415);
  });
});

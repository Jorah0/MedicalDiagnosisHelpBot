import Anthropic, { CredentialsError } from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { AiOpinionSchema, CaseSummarySchema, type AiOpinion, type CaseSummary } from "../src/ai/schema.ts";
import { ALERT_TITLES } from "../src/ai/vocab.ts";
import { findings } from "../src/kb/findings.ts";

const MODEL = "claude-opus-5-5";
const MAX_BODY_BYTES = 64 * 1024;

/** No usable Anthropic credentials on the server. */
export class AiUnavailableError extends Error {}
/** The model declined this request. */
export class AiRefusedError extends Error {}
/** Rate limited or overloaded; try again later. */
export class AiBusyError extends Error {}

const NO_CREDENTIALS =
  "AI assist isn't configured: sign in with `ant auth login` (or set ANTHROPIC_API_KEY) on the machine running the server, then restart it.";

// Stable across requests so it can be cached; the case itself goes in the user message.
const SYSTEM = `You support a clinician using MediDx, a rule-based differential-diagnosis tool. Its knowledge base covers about 60 common and dangerous conditions, so it can miss rare diagnoses and atypical presentations. You receive a de-identified case summary and the tool's ranked differential, including an "Other / not in knowledge base" probability.

Your job:
1. Say in one or two sentences how well the ranked differential explains the case.
2. List up to 6 considerations, most important first. Prioritise conditions the tool is missing or underweighting, especially rare or uncommon ones whose pattern genuinely fits, and any can't-miss emergency. Include a condition already in the differential only when you think it is misranked, and set inKnowledgeBase accordingly. Be calibrated: if common causes fully explain the case, say so and list fewer considerations rather than inventing rare ones.
3. Suggest up to 6 findings from the checklist below that are not yet answered and whose answer would best separate your considerations. Use only the ids listed.

Reason only from the findings given; never assume findings that were not reported. Keep each reasoning to 1-3 sentences and name concrete next tests. This is decision support for a qualified clinician, not a diagnosis.

Checklist findings (id: label):
${findings.map((f) => `${f.id}: ${f.label}`).join("\n")}`;

/** The case as readable text for the model. */
export function buildUserPrompt(s: CaseSummary): string {
  const pct = (p: number) => `${Math.round(p * 1000) / 10}%`;
  const vitals = Object.entries(s.vitals)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k} ${v}`);
  return [
    `Age: ${s.age ?? "unknown"}; sex: ${s.sex ?? "unspecified"}; symptoms started: ${s.onsetDays === undefined ? "unknown" : `${s.onsetDays} days ago`}`,
    `Present: ${s.present.join("; ") || "none recorded"}`,
    `Absent: ${s.absent.join("; ") || "none recorded"}`,
    `History, medications and exposures: ${s.history.join("; ") || "none recorded"}`,
    `Vitals: ${vitals.join(", ") || "none measured"}`,
    `Tool's differential: ${s.differential.map((d) => `${d.name} ${pct(d.probability)}`).join("; ")}; Other / not in knowledge base ${pct(s.otherProbability)}`,
    `Alerts raised: ${s.alerts.map((id) => ALERT_TITLES[id]).join("; ") || "none"}`,
  ].join("\n");
}

/** One Claude call with structured output. Throws the typed errors above for expected failures. */
export async function askClaude(summary: CaseSummary, client = new Anthropic()): Promise<AiOpinion> {
  try {
    const res = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      // Refusal fallback: the API re-runs a declined request on a suitable model within the same call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "high", format: betaZodOutputFormat(AiOpinionSchema) },
      system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: buildUserPrompt(summary) }],
    });
    if (res.stop_reason === "refusal") throw new AiRefusedError("The AI declined to give an opinion on this case.");
    if (!res.parsed_output) throw new Error(`No structured output (stop_reason ${res.stop_reason})`);
    return res.parsed_output;
  } catch (e) {
    if (e instanceof CredentialsError || e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError)
      throw new AiUnavailableError(NO_CREDENTIALS);
    if (e instanceof Anthropic.RateLimitError || e instanceof Anthropic.OverloadedError)
      throw new AiBusyError("The AI service is busy. Try again in a minute.");
    throw e;
  }
}

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) reject(new RangeError("body too large"));
      else chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/** POST /api/ai-assist: validates the de-identified case, asks the model, returns its structured opinion. */
export function createAiHandler(ask: (s: CaseSummary) => Promise<AiOpinion> = (s) => askClaude(s)) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const send = (status: number, body: unknown) => {
      res.statusCode = status;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(body));
    };
    if (req.method !== "POST") return send(405, { error: "Use POST." });
    // Forces a CORS preflight for any cross-site caller, so another web page can't post here and spend credits.
    if ((req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase() !== "application/json")
      return send(415, { error: "Send JSON." });

    let raw: string;
    try {
      raw = await readBody(req, MAX_BODY_BYTES);
    } catch {
      return send(413, { error: "Case summary too large." });
    }
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return send(400, { error: "Body must be JSON." });
    }
    const parsed = CaseSummarySchema.safeParse(json);
    if (!parsed.success) return send(400, { error: "Invalid case summary." });

    try {
      return send(200, await ask(parsed.data));
    } catch (e) {
      if (e instanceof AiUnavailableError) return send(503, { error: e.message });
      if (e instanceof AiBusyError) return send(429, { error: e.message });
      if (e instanceof AiRefusedError) return send(422, { error: e.message });
      console.error("[ai-assist]", e);
      return send(502, { error: "The AI service failed. Try again." });
    }
  };
}

const isLoopback = (addr?: string) => !!addr && (addr === "::1" || addr.startsWith("127.") || addr === "::ffff:127.0.0.1");

/**
 * Serves /api/ai-assist from `vite dev` and `vite preview`. Credentials stay on this machine; only requests
 * from this machine are served, so `--host` can't expose your API credits to the network.
 */
export function aiAssistPlugin(): Plugin {
  const handler = createAiHandler();
  const guarded = (req: IncomingMessage, res: ServerResponse) => {
    // A local tunnel or proxy makes remote callers look like loopback; such requests carry forwarding headers.
    const proxied = req.headers["x-forwarded-for"] !== undefined || req.headers.forwarded !== undefined;
    if (!isLoopback(req.socket.remoteAddress) || proxied) {
      res.statusCode = 403;
      res.end(JSON.stringify({ error: "AI assist only answers requests from this machine." }));
      return;
    }
    void handler(req, res);
  };
  return {
    name: "medidx-ai-assist",
    configureServer(server) {
      server.middlewares.use("/api/ai-assist", guarded);
    },
    configurePreviewServer(server) {
      server.middlewares.use("/api/ai-assist", guarded);
    },
  };
}

import {
  buildSemanticReasoningMessages,
  SEMANTIC_REASONING_RESPONSE_SCHEMA,
  sanitizeSemanticReasoningAssessment,
  validateSemanticReasoningInput
} from "../../src/radar-ai/semantic-reasoning.js";

const MODEL_FALLBACK = "anthropic/claude-sonnet-5.5";
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX = 5;
const MAX_BODY_BYTES = 12000;
const rateLimitBuckets = new Map();

const jsonResult = (status, body, headers = {}) => ({ status, body, headers });

function readBody(body) {
  if (typeof body === "string") {
    try { return JSON.parse(body); } catch { return null; }
  }
  return body;
}

function isSameOrigin(origin, host) {
  if (!origin) return true;
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "https:" || parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1"
      ? parsed.host.toLowerCase() === String(host).toLowerCase()
      : false;
  } catch {
    return false;
  }
}

function consumeRateLimit(userId, now, buckets) {
  const previous = buckets.get(userId) || [];
  const recent = previous.filter(timestamp => now - timestamp < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX) {
    buckets.set(userId, recent);
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - recent[0])) / 1000)) };
  }
  recent.push(now);
  buckets.set(userId, recent);
  if (buckets.size > 2000) {
    for (const [key, timestamps] of buckets) {
      if (!timestamps.some(timestamp => now - timestamp < RATE_LIMIT_WINDOW_MS)) buckets.delete(key);
    }
  }
  return { allowed: true };
}

async function parseJsonResponse(response) {
  try { return await response.json(); } catch { return null; }
}

function readAssistantContent(payload) {
  const message = payload?.choices?.[0]?.message;
  if (typeof message?.content === "string") return message.content;
  if (Array.isArray(message?.content)) {
    return message.content.map(part => typeof part?.text === "string" ? part.text : "").join("");
  }
  return "";
}

/**
 * Handler logic is exported separately so security checks and model failures
 * can be tested without making paid requests to AI Gateway.
 */
export async function handleSemanticReasoningRequest(req, {
  env = process.env,
  fetchImpl = fetch,
  now = () => Date.now(),
  buckets = rateLimitBuckets
} = {}) {
  if (req?.method !== "POST") return jsonResult(405, { error: "method-not-allowed" }, { Allow: "POST" });

  const headers = req.headers || {};
  const origin = headers.origin || headers.Origin || "";
  const host = headers.host || headers.Host || "";
  if (!isSameOrigin(origin, host)) return jsonResult(403, { error: "origin-not-allowed" });

  const authorization = headers.authorization || headers.Authorization || "";
  const tokenMatch = /^Bearer\\s+(.+)$/i.exec(String(authorization));
  if (!tokenMatch) return jsonResult(401, { error: "authentication-required", message: "Entre na sua conta para avaliar a resposta." });
  const accessToken = tokenMatch[1].trim();

  const body = readBody(req.body);
  if (!body || typeof body !== "object" || Array.isArray(body)) return jsonResult(400, { error: "invalid-json" });
  let bodyBytes = 0;
  try { bodyBytes = Buffer.byteLength(JSON.stringify(body), "utf8"); } catch { return jsonResult(400, { error: "invalid-payload" }); }
  if (bodyBytes > MAX_BODY_BYTES) return jsonResult(413, { error: "payload-too-large" });

  const input = validateSemanticReasoningInput(body);
  if (!input.valid) return jsonResult(422, {
    error: "incomplete-assessment-input",
    fields: input.errors,
    message: input.errors.includes("reference-required")
      ? "Esta questão ainda não tem explicação-base suficiente para uma avaliação semântica responsável."
      : "Complete as três partes da resposta com pelo menos 8 palavras em cada uma."
  });

  const supabaseUrl = String(env.VITE_SUPABASE_URL || env.SUPABASE_URL || "").replace(/\\/+$/, "");
  const publishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !publishableKey) return jsonResult(503, { error: "authentication-service-unavailable" });

  let authResponse;
  try {
    authResponse = await fetchImpl(supabaseUrl + "/auth/v1/user", {
      method: "GET",
      headers: { apikey: publishableKey, Authorization: "Bearer " + accessToken },
      signal: AbortSignal.timeout(8000)
    });
  } catch {
    return jsonResult(503, { error: "authentication-service-unavailable", message: "Não foi possível validar sua sessão. Tente novamente." });
  }
  if (!authResponse.ok) return jsonResult(401, { error: "session-expired", message: "Sua sessão expirou. Entre novamente para continuar." });
  const user = await parseJsonResponse(authResponse);
  if (!user?.id) return jsonResult(401, { error: "session-invalid" });

  const rate = consumeRateLimit(String(user.id), now(), buckets);
  if (!rate.allowed) return jsonResult(429, {
    error: "rate-limit",
    message: "Você atingiu o limite temporário de avaliações. Aguarde alguns minutos antes de tentar novamente."
  }, { "Retry-After": String(rate.retryAfterSeconds) });

  const gatewayToken = env.AI_GATEWAY_API_KEY || env.VERCEL_OIDC_TOKEN;
  if (!gatewayToken) return jsonResult(503, {
    error: "ai-provider-not-configured",
    message: "A avaliação por IA ainda não está habilitada neste ambiente. A revisão estrutural continua disponível."
  });

  const model = String(env.RADAR_AI_MODEL || MODEL_FALLBACK).trim();
  let gatewayResponse;
  try {
    gatewayResponse = await fetchImpl("https://ai-gateway.vercel.sh/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + gatewayToken,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model,
        messages: buildSemanticReasoningMessages(input.value),
        max_tokens: 900,
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "radar_semantic_reasoning_assessment",
            strict: true,
            schema: SEMANTIC_REASONING_RESPONSE_SCHEMA
          }
        }
      }),
      signal: AbortSignal.timeout(25000)
    });
  } catch {
    return jsonResult(503, { error: "ai-provider-unavailable", message: "O serviço de IA não respondeu. Tente novamente mais tarde." });
  }

  if (!gatewayResponse.ok) {
    if (gatewayResponse.status === 429) return jsonResult(429, { error: "ai-provider-rate-limit", message: "O serviço de IA está ocupado. Aguarde um pouco e tente novamente." });
    if (gatewayResponse.status === 402) return jsonResult(503, { error: "ai-credits-unavailable", message: "O serviço de IA está sem créditos disponíveis no momento." });
    if (gatewayResponse.status === 401 || gatewayResponse.status === 403) return jsonResult(503, { error: "ai-provider-authentication", message: "A autenticação do serviço de IA precisa ser configurada na Vercel." });
    return jsonResult(503, { error: "ai-provider-unavailable", message: "Não foi possível concluir a avaliação por IA neste momento." });
  }

  const gatewayPayload = await parseJsonResponse(gatewayResponse);
  const assistantContent = readAssistantContent(gatewayPayload);
  let rawAssessment;
  try { rawAssessment = JSON.parse(assistantContent); } catch { rawAssessment = null; }
  const assessment = sanitizeSemanticReasoningAssessment(rawAssessment, input.value.fields);
  if (!assessment) return jsonResult(502, { error: "invalid-ai-assessment", message: "A IA retornou uma avaliação fora do formato esperado. Nenhuma nota ou progresso foi registrado." });

  return jsonResult(200, {
    assessment,
    provider: "Vercel AI Gateway",
    model
  });
}

export default async function handler(req, res) {
  const result = await handleSemanticReasoningRequest(req);
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  for (const [key, value] of Object.entries(result.headers || {})) res.setHeader(key, value);
  return res.status(result.status).json(result.body);
}

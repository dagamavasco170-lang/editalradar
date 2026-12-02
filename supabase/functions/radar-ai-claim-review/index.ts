import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

async function requireAdmin(req: Request) {
  const authorization = req.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token || !supabaseUrl || !anonKey || !serviceKey) throw new Error("Autenticação ou configuração incompleta.");
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: "Bearer " + token } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await userClient.auth.getUser(token);
  if (error || !data?.user) throw new Error("Sessão inválida ou expirada.");
  if (data.user.app_metadata?.role !== "admin") throw new Error("Acesso restrito a administradores.");
  return {
    user: data.user,
    userClient,
    service: createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } }),
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  let body: any;
  try {
    const raw = await req.text();
    if (raw.length > 12000) return json({ error: "Solicitação excede o limite permitido." }, 413);
    body = JSON.parse(raw);
  } catch {
    return json({ error: "JSON inválido." }, 400);
  }

  let actor: Awaited<ReturnType<typeof requireAdmin>>;
  try {
    actor = await requireAdmin(req);
  } catch {
    return json({ error: "Não foi possível autenticar ou autorizar a operação administrativa." }, 403);
  }

  try {
    if (body?.mode === "list_pending") {
      const { data: candidates, error } = await actor.service
        .from("radar_ai_tutor_candidates")
        .select("id,question_id,answer,source_snapshot,source_snapshot_sha256,status,created_by,created_at")
        .eq("status", "pending")
        .neq("created_by", actor.user.id)
        .order("created_at", { ascending: true })
        .limit(100);
      if (error) throw error;
      const ids = (candidates || []).map((row: any) => row.id);
      let events: any[] = [];
      if (ids.length) {
        const { data, error: eventError } = await actor.service
          .from("radar_ai_tutor_claim_review_events")
          .select("candidate_id,claim_index,decision,rationale,reviewer_id,reviewed_at,decision_version")
          .in("candidate_id", ids)
          .order("decision_version", { ascending: false });
        if (eventError) throw eventError;
        events = data || [];
      }
      return json({ candidates: candidates || [], reviewEvents: events });
    }

    if (body?.mode === "review_claim") {
      const candidateId = String(body?.candidateId || "");
      const claimIndex = Number(body?.claimIndex);
      const decision = String(body?.decision || "");
      const rationale = typeof body?.rationale === "string" ? body.rationale.trim() : "";
      if (!/^[0-9a-f-]{36}$/i.test(candidateId)
        || !Number.isSafeInteger(claimIndex) || claimIndex < 0 || claimIndex > 39
        || !["supported", "contradicted", "insufficient_evidence", "needs_specialist_review"].includes(decision)
        || rationale.length > 2000
        || (decision !== "supported" && rationale.length < 20)) {
        return json({ error: "Dados da revisão inválidos. Decisões diferentes de 'sustentada' exigem justificativa de pelo menos 20 caracteres." }, 400);
      }
      const { data, error } = await actor.userClient.rpc("review_radar_ai_tutor_claim", {
        p_candidate_id: candidateId,
        p_claim_index: claimIndex,
        p_decision: decision,
        p_rationale: rationale,
      });
      if (error) {
        const status = error.code === "42501" ? 403 : error.code === "P0002" ? 404 : 409;
        return json({ error: error.message || "Não foi possível registrar a revisão." }, status);
      }
      return json({ result: data });
    }

    return json({ error: "Modo de operação desconhecido." }, 400);
  } catch (error) {
    console.error("radar-ai-claim-review failed:", error);
    return json({ error: "Falha interna no fluxo de revisão humana." }, 500);
  }
});

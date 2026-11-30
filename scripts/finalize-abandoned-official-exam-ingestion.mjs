#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { deriveIngestionRunId } from "./automatic-official-exam-ingestion.mjs";

const EXPECTED_SUPABASE_ORIGIN = "https://xrdtqbatynoofkjtjgeq.supabase.co";
const INTERRUPTION_REASON = "O job de ingestão terminou antes do encerramento normal; o pós-job marcou a execução como failed para não manter um registro running indefinidamente.";

function authHeaders(serviceKey, prefer) {
  return {
    apikey: serviceKey,
    Authorization: "Bearer " + serviceKey,
    Accept: "application/json",
    ...(prefer ? { Prefer: prefer } : {}),
    "Content-Type": "application/json"
  };
}

export async function finalizeAbandonedIngestionRun(
  runId,
  {
    fetchImpl = fetch,
    supabaseUrl = process.env.SUPABASE_URL,
    serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY,
    now = () => new Date()
  } = {}
) {
  const id = String(runId || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) {
    throw new Error("ID da execução de ingestão inválido.");
  }
  if (!supabaseUrl || !serviceKey) return { status: "skipped_missing_credentials" };

  let base;
  try { base = new URL(String(supabaseUrl)); }
  catch { throw new Error("SUPABASE_URL inválida no finalizador de ingestão."); }
  if (base.protocol !== "https:" || base.origin !== EXPECTED_SUPABASE_ORIGIN
    || base.pathname !== "/" || base.username || base.password || base.search || base.hash) {
    throw new Error("SUPABASE_URL não corresponde ao projeto EditalRadar permitido.");
  }

  const endpoint = new URL("/rest/v1/study_exam_ingestion_runs", EXPECTED_SUPABASE_ORIGIN);
  endpoint.searchParams.set("id", "eq." + id);
  endpoint.searchParams.set("select", "id,mode,status,failed_count,report,started_at");
  endpoint.searchParams.set("limit", "1");

  const read = await fetchImpl(endpoint.href, {
    method: "GET",
    headers: authHeaders(serviceKey),
    signal: AbortSignal.timeout(15000)
  });
  if (!read.ok) throw new Error("Não foi possível consultar o registro de ingestão (HTTP " + read.status + ").");
  const rows = await read.json();
  if (!Array.isArray(rows)) throw new Error("Resposta inválida ao consultar o registro de ingestão.");
  const row = rows[0];
  if (!row) return { status: "missing_run" };
  if (row.status !== "running") return { status: "already_finalized", runStatus: row.status };

  const completedAt = now().toISOString();
  const existingReport = row.report && typeof row.report === "object" && !Array.isArray(row.report)
    ? row.report : {};
  const previousFailures = Array.isArray(existingReport.failures) ? existingReport.failures : [];
  const report = {
    ...existingReport,
    runId: id,
    mode: row.mode,
    startedAt: row.started_at || existingReport.startedAt || null,
    completedAt,
    recovery: {
      mechanism: "github_actions_always_post_job",
      status: "failed",
      reason: INTERRUPTION_REASON
    },
    failures: [...previousFailures, {
      source: "github-actions",
      reason: INTERRUPTION_REASON
    }]
  };

  const patchUrl = new URL(endpoint.href);
  patchUrl.searchParams.set("status", "eq.running");
  const patch = await fetchImpl(patchUrl.href, {
    method: "PATCH",
    headers: authHeaders(serviceKey, "return=representation"),
    body: JSON.stringify({
      status: "failed",
      completed_at: completedAt,
      failed_count: Math.max(0, Number(row.failed_count) || 0) + 1,
      report
    }),
    signal: AbortSignal.timeout(15000)
  });
  if (!patch.ok) throw new Error("Não foi possível finalizar o registro interrompido (HTTP " + patch.status + ").");
  const updatedRows = await patch.json();
  if (Array.isArray(updatedRows) && updatedRows.length) {
    return { status: "finalized_as_failed", runId: id, completedAt };
  }

  // Another process may have completed the row between the read and conditional PATCH.
  const reread = await fetchImpl(endpoint.href, {
    method: "GET",
    headers: authHeaders(serviceKey),
    signal: AbortSignal.timeout(15000)
  });
  if (!reread.ok) throw new Error("Não foi possível confirmar o estado final do registro (HTTP " + reread.status + ").");
  const latestRows = await reread.json();
  const latest = Array.isArray(latestRows) ? latestRows[0] : null;
  if (latest && latest.status !== "running") {
    return { status: "already_finalized", runStatus: latest.status };
  }
  throw new Error("O registro permaneceu running após a tentativa de finalização condicional.");
}

async function main() {
  const runId = deriveIngestionRunId(process.env.GITHUB_RUN_ID);
  const result = await finalizeAbandonedIngestionRun(runId);
  process.stdout.write(JSON.stringify(result) + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error?.message || error);
    process.exitCode = 1;
  });
}

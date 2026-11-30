import test from "node:test";
import assert from "node:assert/strict";
import { finalizeAbandonedIngestionRun } from "./finalize-abandoned-official-exam-ingestion.mjs";

const RUN_ID = "12345678-1234-4234-8234-123456789abc";
const SUPABASE_URL = "https://xrdtqbatynoofkjtjgeq.supabase.co";
const SERVICE_KEY = "service-role-fixture";

function response(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return body; }
  };
}

test("finaliza como failed uma execução ainda running após interrupção do job", async () => {
  const calls = [];
  const fixedNow = new Date("2026-11-30T23:30:00.000Z");
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    if (options.method === "GET") {
      return response([{
        id: RUN_ID, mode: "publish", status: "running", failed_count: 2,
        started_at: "2026-11-30T22:00:00.000Z", report: { sourcesChecked: 3, failures: [] }
      }]);
    }
    return response([{ id: RUN_ID, status: "failed", completed_at: fixedNow.toISOString() }]);
  };
  const result = await finalizeAbandonedIngestionRun(RUN_ID, {
    fetchImpl, supabaseUrl: SUPABASE_URL, serviceKey: SERVICE_KEY, now: () => fixedNow
  });
  assert.equal(result.status, "finalized_as_failed");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].options.method, "GET");
  assert.equal(calls[1].options.method, "PATCH");
  assert.match(calls[1].url, /status=eq\.running/);
  const payload = JSON.parse(calls[1].options.body);
  assert.equal(payload.status, "failed");
  assert.equal(payload.completed_at, fixedNow.toISOString());
  assert.equal(payload.failed_count, 3);
  assert.equal(payload.report.sourcesChecked, 3);
  assert.equal(payload.report.recovery.mechanism, "github_actions_always_post_job");
  assert.equal(payload.report.failures.length, 1);
});

test("não altera uma execução já finalizada", async () => {
  let calls = 0;
  const result = await finalizeAbandonedIngestionRun(RUN_ID, {
    fetchImpl: async () => { calls += 1; return response([{ id: RUN_ID, status: "completed" }]); },
    supabaseUrl: SUPABASE_URL, serviceKey: SERVICE_KEY
  });
  assert.equal(result.status, "already_finalized");
  assert.equal(result.runStatus, "completed");
  assert.equal(calls, 1);
});

test("não altera nada quando o registro da execução não existe", async () => {
  let calls = 0;
  const result = await finalizeAbandonedIngestionRun(RUN_ID, {
    fetchImpl: async () => { calls += 1; return response([]); },
    supabaseUrl: SUPABASE_URL, serviceKey: SERVICE_KEY
  });
  assert.equal(result.status, "missing_run");
  assert.equal(calls, 1);
});

test("se o patch condicional perder uma corrida, respeita o estado já finalizado", async () => {
  let calls = 0;
  const result = await finalizeAbandonedIngestionRun(RUN_ID, {
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) return response([{ id: RUN_ID, mode: "publish", status: "running", failed_count: 0, report: {} }]);
      if (calls === 2) return response([]);
      return response([{ id: RUN_ID, status: "completed" }]);
    },
    supabaseUrl: SUPABASE_URL, serviceKey: SERVICE_KEY
  });
  assert.equal(result.status, "already_finalized");
  assert.equal(result.runStatus, "completed");
  assert.equal(calls, 3);
});

test("recusa destino Supabase que não seja o projeto EditalRadar", async () => {
  await assert.rejects(
    finalizeAbandonedIngestionRun(RUN_ID, {
      fetchImpl: async () => response([]),
      supabaseUrl: "https://other-project.supabase.co",
      serviceKey: SERVICE_KEY
    }),
    /não corresponde ao projeto EditalRadar/
  );
});

test("pula sem erro quando workflow não tem credenciais e não existe run a finalizar", async () => {
  const result = await finalizeAbandonedIngestionRun(RUN_ID, {
    supabaseUrl: "", serviceKey: ""
  });
  assert.equal(result.status, "skipped_missing_credentials");
});

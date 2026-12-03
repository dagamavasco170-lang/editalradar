import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../.github/workflows/automation-health.yml", import.meta.url), "utf8");

test("freshness SLA inclui somente workflows realmente agendados", () => {
  const block = workflow.match(/const workflows = \[([\s\S]*?)\n            \];/);
  assert.ok(block, "scheduled workflow configuration exists");
  assert.match(block[1], /source-monitor\.yml/);
  assert.match(block[1], /dependency-autofix\.yml/);
  assert.doesNotMatch(block[1], /question-automation\.yml/);
});

test("cancelamentos e skips não são classificados como falhas de saúde", () => {
  assert.match(
    workflow,
    /\["failure",\s*"timed_out",\s*"startup_failure",\s*"action_required"\]\.includes\(run\.conclusion\)/
  );
  assert.doesNotMatch(workflow, /run\.conclusion !== "success"/);
});

test("falhas são paginadas separadamente por evento para não serem ocultadas por execuções auxiliares", () => {
  const events = workflow.match(/const failureEvents = \[([^\]]+)\]/);
  assert.ok(events, "failure event filters are declared");
  assert.deepEqual(
    [...events[1].matchAll(/"([^"]+)"/g)].map(match => match[1]),
    ["push", "workflow_dispatch", "schedule"]
  );
  const start = workflow.indexOf("const failureEvents =");
  const end = workflow.indexOf("const recentFailures =", start);
  assert.ok(start >= 0 && end > start, "failure workflow query block exists");
  const queryBlock = workflow.slice(start, end);
  assert.match(queryBlock, /Promise\.all\(failureEvents\.map\(event =>/);
  assert.match(queryBlock, /workflow_id: workflow\.file/);
  assert.match(queryBlock, /branch: "main"/);
  assert.match(queryBlock, /event,/);
  assert.match(queryBlock, /per_page: 10/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const edgeFunction = await readFile(
  new URL("../supabase/functions/radar-ai-training/index.ts", import.meta.url),
  "utf8"
);
const buildWorkflow = await readFile(
  new URL("../.github/workflows/build.yml", import.meta.url),
  "utf8"
);

test(
  "direct bulk curation requests fail closed while official rights scope is unverified",
  () => {
    const route = edgeFunction.match(
      /case "curate_official_corpus":\\s*\\{([\\s\\S]*?)\\n\\s{6}\\}/
    );
    assert.ok(route, "bulk curation route must remain explicit");
    assert.match(route[1], /return json\\([\\s\\S]*?},\\s*409\\)/);
    assert.match(
      route[1],
      /curadoria em lote do corpus oficial está suspensa/i
    );
    assert.doesNotMatch(route[1], /curateOfficialCorpus\\s*\\(/);
  }
);

test(
  "manual official-question curation requires a per-question rights note",
  () => {
    const start = edgeFunction.indexOf("async function curateQuestion(");
    const end = edgeFunction.indexOf("function normalizeExamGroupPart(", start);
    assert.ok(
      start >= 0 && end > start,
      "curateQuestion function must exist"
    );
    const implementation = edgeFunction.slice(start, end);
    assert.match(implementation, /rightsNote\\.length < 20/);
    assert.match(
      implementation,
      /autorização específica para treinamento e seu escopo/i
    );
    assert.match(
      implementation,
      /rights_review_status !== "accepted"/
    );
  }
);

test(
  "main deployment publishes the training Edge Function after migrations and before Pages",
  () => {
    const start = buildWorkflow.indexOf("\\n  supabase-functions:");
    const end = buildWorkflow.indexOf("\\n  deploy:", start);
    assert.ok(
      start >= 0 && end > start,
      "Supabase function deployment job must exist"
    );
    const job = buildWorkflow.slice(start, end);
    assert.match(job, /needs:\\s*\\[build,\\s*supabase-migrations\\]/);
    assert.match(
      job,
      /supabase functions deploy radar-ai-training --use-api --yes/
    );
    assert.ok(
      job.includes(
        "for function_name in radar-ai-claim-review radar-ai-tutor radar-ai-training search-video-lessons; do"
      )
    );
  }
);

import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const readProjectFile = (path) =>
  readFile(new URL(path, import.meta.url), "utf8");

const [androidWorkflow, webWorkflow] = await Promise.all([
  readProjectFile("../.github/workflows/android-release.yml"),
  readProjectFile("../.github/workflows/build.yml"),
]);

test("Android calcula automaticamente a próxima versão patch", () => {
  assert.ok(
    androidWorkflow.includes("Calculate Android release version automatically"),
  );
  assert.ok(androidWorkflow.includes('["git", "tag", "--list", "android-v*"'));
  assert.ok(androidWorkflow.includes("version <= latest"));
  assert.ok(androidWorkflow.includes("latest[2] + 1"));
  assert.ok(androidWorkflow.includes("version[0] * 1_000_000"));
  assert.ok(androidWorkflow.includes("code > 2_100_000_000"));
  assert.ok(androidWorkflow.includes("cancel-in-progress:"));
  assert.ok(androidWorkflow.includes("github.event_name == "));
});

test("Android só publica uma release quando o aplicativo muda", () => {
  assert.ok(
    androidWorkflow.includes(
      "Detect unreleased Android changes since last release tag",
    ),
  );
  assert.ok(
    androidWorkflow.includes(
      'git diff --name-only "$latest_tag" "$GITHUB_SHA"',
    ),
  );
  assert.ok(androidWorkflow.includes("release_required:"));
  assert.ok(androidWorkflow.includes("steps.changes.outputs.required"));
  assert.ok(androidWorkflow.includes("outputs.release_required == 'true'"));
});

test("Vercel é validada automaticamente em cada push na main", () => {
  assert.ok(
    webWorkflow.includes("Verificar produção na Vercel automaticamente"),
  );
  assert.ok(webWorkflow.includes("github.event_name == 'push'"));
  assert.ok(webWorkflow.includes("Detect web app changes"));
  assert.ok(webWorkflow.includes("web_deploy_required"));
  assert.ok(webWorkflow.includes("needs.build.outputs.web_deploy_required"));
  assert.ok(webWorkflow.includes("npx playwright test e2e/version.spec.js"));
  assert.ok(
    webWorkflow.includes("curl --fail --location --connect-timeout 10"),
  );
  assert.ok(!webWorkflow.includes("Verificar produção na Vercel (opcional)"));
});

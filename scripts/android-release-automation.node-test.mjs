import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const readProjectFile = (path) =>
  readFile(new URL(path, import.meta.url), "utf8");

const [androidWorkflow, webWorkflow] = await Promise.all([
  readProjectFile("../.github/workflows/android-release.yml"),
  readProjectFile("../.github/workflows/build.yml"),
]);

test("Android gera uma versão única e crescente em cada push na main", () => {
  assert.ok(
    androidWorkflow.includes("Calculate Android release version automatically"),
  );
  assert.ok(androidWorkflow.includes("patch = 1000 + run_number"));
  assert.ok(
    androidWorkflow.includes(
      "version[0] * 1_000_000 + version[1] * 1_000 + version[2]",
    ),
  );
  assert.ok(androidWorkflow.includes("code > 2_100_000_000"));
  assert.ok(androidWorkflow.includes("branches: [main]"));
  assert.ok(
    androidWorkflow.includes(
      "group: editalradar-android-release-${{ github.run_id }}",
    ),
  );
  assert.ok(androidWorkflow.includes("cancel-in-progress: false"));
  assert.ok(androidWorkflow.includes("versionName"));
  assert.ok(androidWorkflow.includes("versionCode"));
});
test("Android só compila e publica quando há mudanças nativas relevantes", () => {
  assert.ok(androidWorkflow.includes("Upload build artifacts"));
  assert.ok(
    androidWorkflow.includes(
      "Build verification APK when signing is not configured",
    ),
  );
  assert.ok(androidWorkflow.includes("Build permanently signed APK and AAB"));
  assert.ok(androidWorkflow.includes("release_ready:"));
  assert.ok(
    androidWorkflow.includes(
      "needs.android-build.outputs.release_ready == 'true'",
    ),
  );
  assert.ok(
    androidWorkflow.includes("needs.android-smoke.result == 'success'"),
  );
  assert.ok(androidWorkflow.includes("github.event_name == 'push'"));
  assert.ok(androidWorkflow.includes("uses: softprops/action-gh-release@v3"));
  assert.ok(
    androidWorkflow.includes(
      "tag_name: android-v${{ needs.android-build.outputs.version_name }}",
    ),
  );
  assert.ok(
    androidWorkflow.includes(
      "release_required: ${{ steps.source.outputs.release_required }}",
    ),
  );
  assert.ok(
    androidWorkflow.includes(
      "needs.freshness.outputs.release_required == 'true'",
    ),
  );
  assert.ok(
    androidWorkflow.includes(
      'git diff --name-only "$latest_tag" "$GITHUB_SHA"',
    ),
  );
  assert.ok(androidWorkflow.includes("android/app/src/"));
  assert.ok(androidWorkflow.includes("github.event_name != 'pull_request'"));
  assert.ok(androidWorkflow.includes("id: freshness"));
  assert.ok(
    androidWorkflow.includes('core.setOutput("is_latest", String(isLatest))'),
  );
  assert.ok(
    androidWorkflow.includes(
      "make_latest: ${{ steps.freshness.outputs.is_latest }}",
    ),
  );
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

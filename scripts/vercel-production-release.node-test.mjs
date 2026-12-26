import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolveGitHubPagesBasePath } from "./github-pages-path.mjs";

const [
  workflow,
  buildWorkflow,
  vercelConfigSource,
  viteConfigSource,
  githubPagesPathSource,
] = await Promise.all([
  readFile(
    new URL(
      "../.github/workflows/vercel-production-release.yml",
      import.meta.url,
    ),
    "utf8",
  ),
  readFile(new URL("../.github/workflows/build.yml", import.meta.url), "utf8"),
  readFile(new URL("../vercel.json", import.meta.url), "utf8"),
  readFile(new URL("../vite.config.js", import.meta.url), "utf8"),
  readFile(new URL("./github-pages-path.mjs", import.meta.url), "utf8"),
]);
const vercelConfig = JSON.parse(vercelConfigSource);

function getStep(source, name) {
  const start = source.indexOf(`      - name: ${name}\n`);
  assert.notEqual(start, -1, `workflow step "${name}" exists`);
  const remainder = source.slice(start);
  const nextStep = remainder.search(/\n      - name: /);
  return nextStep === -1 ? remainder : remainder.slice(0, nextStep);
}

function getJob(source, name) {
  const start = source.indexOf(`  ${name}:\n`);
  assert.notEqual(start, -1, `workflow job "${name}" exists`);
  const remainder = source.slice(start);
  const nextJob = remainder.search(/\n  [a-z0-9_-]+:\n/);
  return nextJob === -1 ? remainder : remainder.slice(0, nextJob);
}

test("main não inicia deploy Git e os previews continuam ativos", () => {
  assert.equal(vercelConfig.git.deploymentEnabled.main, false);
  assert.notEqual(vercelConfig.git.deploymentEnabled, false);
});

test("pushes web na main publicam automaticamente e o dispatch manual permanece como fallback", () => {
  const triggers = workflow.slice(0, workflow.indexOf("\npermissions:"));
  assert.ok(triggers.includes("push:"));
  assert.ok(triggers.includes("branches: [main]"));
  assert.ok(triggers.includes('"src/**"'));
  assert.ok(triggers.includes('"public/**"'));
  assert.ok(triggers.includes("workflow_dispatch:"));
  assert.ok(triggers.includes("confirm_production:"));
  assert.ok(triggers.includes("default: no"));
  assert.ok(triggers.includes("- no"));
  assert.ok(triggers.includes("- deploy"));
  assert.doesNotMatch(triggers, /^\s+pull_request:/m);
});

test("todos os jobs da publicação exigem main e aceitam push ou dispatch confirmado", () => {
  for (const jobName of [
    "checks",
    "code-quality",
    "supabase-preflight",
    "deploy",
    "deploy-e2e",
    "promote",
  ]) {
    const job = getJob(workflow, jobName);
    assert.ok(job.includes("github.ref == 'refs/heads/main'"));
    assert.ok(job.includes("github.event_name == 'push'"));
    assert.ok(job.includes("github.event_name == 'workflow_dispatch'"));
    assert.ok(job.includes("inputs.confirm_production == 'deploy'"));
  }
  const deploy = getJob(workflow, "deploy");
  assert.match(deploy, /needs:\s*\[checks, code-quality, supabase-preflight\]/);
  assert.ok(deploy.includes("name: vercel-production"));
  assert.match(getJob(workflow, "deploy-e2e"), /needs:\s*\[deploy\]/);
  assert.match(getJob(workflow, "promote"), /needs:\s*\[deploy, deploy-e2e\]/);
});

test("o preflight Supabase bloqueia migrations pendentes", () => {
  const preflight = getJob(workflow, "supabase-preflight");
  assert.ok(preflight.includes("supabase migration list --remote="));
  assert.ok(preflight.includes("supabase db push --dry-run"));
  assert.ok(preflight.includes("Would push these migrations:"));
  assert.ok(preflight.includes("Remote database is up to date."));
  assert.ok(!preflight.includes("supabase db push --yes"));
  assert.ok(!preflight.includes("supabase migration repair"));
});

test("Vercel usa base raiz por variável própria", () => {
  assert.ok(viteConfigSource.includes("base: appBasePath,"));
  assert.ok(viteConfigSource.includes("resolveGitHubPagesBasePath()"));
  assert.ok(
    githubPagesPathSource.includes("override = process.env.VITE_BASE_PATH"),
  );
  assert.ok(githubPagesPathSource.includes('if (!githubActions) return "/";'));
  assert.equal(
    resolveGitHubPagesBasePath({
      githubActions: true,
      repository: "dagamavasco170-lang/editalradar",
      override: "/",
    }),
    "/",
  );
  assert.equal(resolveGitHubPagesBasePath({ githubActions: false }), "/");

  const buildStep = getStep(
    getJob(workflow, "deploy"),
    "Gerar build Vercel para a raiz do domínio",
  );
  assert.ok(buildStep.includes('VITE_BASE_PATH: "/"'));
  assert.doesNotMatch(buildStep, /GITHUB_ACTIONS:/);
});

test("o deployment staged passa por Playwright sem OIDC antes da promoção", () => {
  const stage = getJob(workflow, "deploy");
  const browserTests = getJob(workflow, "deploy-e2e");
  const promotion = getJob(workflow, "promote");
  const stageIndex = stage.indexOf(
    "vercel deploy --prebuilt --prod --skip-domain",
  );
  const testIndex = browserTests.indexOf("run: npm run test:e2e");
  const freshnessIndex = promotion.indexOf(
    'gh api "repos/${GITHUB_REPOSITORY}/branches/main"',
  );
  const shaCheckIndex = promotion.indexOf(
    '[[ "$current_sha" != "$TARGET_SHA" ]]',
  );
  const promoteIndex = promotion.indexOf('vercel promote "$DEPLOYMENT_URL"');
  assert.ok(stageIndex >= 0);
  assert.ok(testIndex >= 0);
  assert.ok(promotion.includes("needs: [deploy, deploy-e2e]"));
  assert.ok(freshnessIndex >= 0);
  assert.ok(shaCheckIndex > freshnessIndex);
  assert.ok(promoteIndex > shaCheckIndex);
  assert.ok(promotion.includes("GH_TOKEN: ${{ github.token }}"));
  assert.ok(stage.includes('VITE_BASE_PATH: "/"'));
  assert.ok(stage.includes("GITHUB_SHA: ${{ github.sha }}"));
  assert.ok(stage.includes("url: ${{ steps.stage.outputs.url }}"));
  assert.ok(
    browserTests.includes(
      "PLAYWRIGHT_BASE_URL: ${{ needs.deploy.outputs.url }}",
    ),
  );
  assert.ok(browserTests.includes("EXPECTED_APP_COMMIT: ${{ github.sha }}"));
  assert.doesNotMatch(
    browserTests,
    /id-token:\s*write|VERCEL_TOKEN|VERCEL_ORG_ID/,
  );
});

test("a URL do deployment staged usa escapes corretos de shell e regex", () => {
  const stage = getStep(
    getJob(workflow, "deploy"),
    "Criar deployment staged sem trocar os domínios de produção",
  );
  assert.ok(stage.includes("printf '%s\\n' \"$deployment_output\""));
  assert.ok(stage.includes("grep -Eo 'https://[[:alnum:].-]+\\.vercel\\.app'"));
  assert.ok(!stage.includes("printf '%s\\\\n' \"$deployment_output\""));
  assert.ok(
    !stage.includes("grep -Eo 'https://[[:alnum:].-]+\\\\.vercel\\\\.app'"),
  );
});

test("stage e promoção autenticam via OIDC com IDs fixos do projeto", () => {
  for (const jobName of ["deploy", "promote"]) {
    const job = getJob(workflow, jobName);
    assert.ok(job.includes("id-token: write"));
    assert.ok(
      job.includes(
        "uses: vercel/authenticate-cli-action@1d60c0e74a487523ecfe0345df7d8045e187d70a",
      ),
    );
    assert.ok(job.includes("team: team_9ASbHCL5Ry0pA0MsCySdjRWI"));
    assert.ok(
      job.includes("VERCEL_PROJECT_ID: prj_zL9jS7T8Ohal0SMglycjbLAlpoMl"),
    );
    assert.ok(job.includes('test -n "$VERCEL_TOKEN"'));
    assert.ok(job.includes('test "$VERCEL_ORG_ID" ='));
    assert.doesNotMatch(
      job,
      /secrets\.VERCEL_TOKEN|vars\.VERCEL_ORG_ID|vars\.VERCEL_PROJECT_ID/,
    );
    assert.doesNotMatch(job, /--token=/);
    const cliInstallIndex = job.indexOf(
      "run: npm install --global vercel@latest",
    );
    const authIndex = job.indexOf("Autenticar Vercel CLI");
    assert.ok(cliInstallIndex >= 0);
    assert.ok(authIndex > cliInstallIndex);
  }
  assert.doesNotMatch(getJob(workflow, "deploy-e2e"), /id-token:\s*write/);
  assert.ok(getJob(workflow, "deploy").includes("timeout-minutes: 30"));
});

test("o token OIDC da Vercel nunca é entregue ao job Playwright", () => {
  const preflight = getJob(workflow, "supabase-preflight");
  assert.doesNotMatch(preflight, /\n    env:\n      SUPABASE_ACCESS_TOKEN:/);
  for (const stepName of [
    "Validar credenciais do Supabase",
    "Consultar histórico remoto",
    "Bloquear publicação se houver migrations pendentes",
  ]) {
    const step = getStep(preflight, stepName);
    assert.ok(step.includes("secrets.SUPABASE_ACCESS_TOKEN"));
    assert.ok(step.includes("secrets.SUPABASE_DB_PASSWORD"));
  }
  assert.doesNotMatch(
    getStep(preflight, "Instalar Supabase CLI"),
    /SUPABASE_ACCESS_TOKEN|SUPABASE_DB_PASSWORD/,
  );

  const browserTests = getJob(workflow, "deploy-e2e");
  assert.doesNotMatch(
    browserTests,
    /id-token:\s*write|VERCEL_TOKEN|VERCEL_ORG_ID|VERCEL_PROJECT_ID|--token=/,
  );
  assert.ok(
    browserTests.includes(
      "PLAYWRIGHT_BASE_URL: ${{ needs.deploy.outputs.url }}",
    ),
  );
  assert.ok(getJob(workflow, "deploy").includes("id-token: write"));
  assert.ok(getJob(workflow, "promote").includes("id-token: write"));
});

test("a CI normal não aguarda mais um deploy Git automático da Vercel", () => {
  assert.ok(!buildWorkflow.includes("vercel-production-test:"));
  assert.ok(!buildWorkflow.includes("vercel-production-gate:"));
});

test("o upload staged não bloqueia e a prontidão valida HTTP e SHA antes do Playwright", () => {
  const stage = getStep(
    getJob(workflow, "deploy"),
    "Criar deployment staged sem trocar os domínios de produção",
  );
  assert.ok(
    stage.includes(
      "vercel deploy --prebuilt --prod --skip-domain --yes --no-wait",
    ),
  );

  const browserTests = getJob(workflow, "deploy-e2e");
  const readiness = getStep(
    browserTests,
    "Aguardar deployment staged servir o commit esperado",
  );
  const readinessIndex = browserTests.indexOf(
    "Aguardar deployment staged servir o commit esperado",
  );
  const testIndex = browserTests.indexOf("run: npm run test:e2e");

  assert.ok(readiness.includes("curl --fail --location --silent"));
  assert.ok(
    readiness.includes(
      'grep -Fq "data-app-commit=\\\"$EXPECTED_APP_COMMIT\\\""',
    ),
  );
  assert.ok(readiness.includes("--max-time 5"));\n  assert.ok(readiness.includes("seq 1 30"));
  assert.ok(readinessIndex >= 0);
  assert.ok(testIndex > readinessIndex);
  assert.ok(
    readiness.includes("PLAYWRIGHT_BASE_URL: ${{ needs.deploy.outputs.url }}"),
  );
  assert.ok(readiness.includes("EXPECTED_APP_COMMIT: ${{ github.sha }}"));
});

test("execuções de commits distintos não bloqueiam a promoção mais recente", () => {
  assert.ok(
    workflow.includes(
      "group: editalradar-vercel-production-release-${{ github.sha }}",
    ),
  );
  assert.ok(workflow.includes("cancel-in-progress: false"));

  const promotion = getJob(workflow, "promote");
  assert.ok(promotion.includes('[[ "$current_sha" != "$TARGET_SHA" ]]'));
  assert.ok(promotion.includes("TARGET_SHA: ${{ github.sha }}"));
});

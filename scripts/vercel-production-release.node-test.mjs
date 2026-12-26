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

test("todos os jobs exigem main e aceitam push ou dispatch explicitamente confirmado", () => {
  for (const jobName of [
    "checks",
    "code-quality",
    "supabase-preflight",
    "deploy",
  ]) {
    const job = getJob(workflow, jobName);
    assert.ok(job.includes("github.ref == 'refs/heads/main'"));
    assert.ok(job.includes("github.event_name == 'push'"));
    assert.ok(job.includes("github.event_name == 'workflow_dispatch'"));
    assert.ok(job.includes("inputs.confirm_production == 'deploy'"));
  }
  const deploy = getJob(workflow, "deploy");
  assert.match(deploy, /needs:\s*\[checks, code-quality, supabase-preflight\]/);
  assert.ok(deploy.includes("environment:"));
  assert.ok(deploy.includes("name: vercel-production"));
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

test("o deployment staged é testado antes da promoção", () => {
  const deploy = getJob(workflow, "deploy");
  const stageIndex = deploy.indexOf(
    "vercel deploy --prebuilt --prod --skip-domain",
  );
  const testIndex = deploy.indexOf("run: npm run test:e2e");
  const promotionStep = getStep(
    deploy,
    "Revalidar main e promover deployment aprovado",
  );
  const freshnessIndex = promotionStep.indexOf(
    'gh api "repos/${GITHUB_REPOSITORY}/branches/main"',
  );
  const shaCheckIndex = promotionStep.indexOf(
    '[[ "$current_sha" != "$TARGET_SHA" ]]',
  );
  const promoteIndex = promotionStep.indexOf(
    'vercel promote "$DEPLOYMENT_URL"',
  );
  assert.ok(stageIndex >= 0);
  assert.ok(testIndex > stageIndex);
  assert.ok(
    deploy.indexOf("Revalidar main e promover deployment aprovado") > testIndex,
  );
  assert.ok(freshnessIndex >= 0);
  assert.ok(shaCheckIndex > freshnessIndex);
  assert.ok(promoteIndex > shaCheckIndex);
  assert.ok(promotionStep.includes("GH_TOKEN: ${{ github.token }}"));
  assert.ok(deploy.includes('VITE_BASE_PATH: "/"'));
  assert.ok(deploy.includes("GITHUB_SHA: ${{ github.sha }}"));
  assert.ok(deploy.includes("run: npm run test:e2e"));
  assert.ok(
    deploy.includes("PLAYWRIGHT_BASE_URL: ${{ steps.stage.outputs.url }}"),
  );
});

test("a Vercel autentica com OIDC curto e IDs públicos fixos do projeto", () => {
  const deploy = getJob(workflow, "deploy");
  assert.ok(deploy.includes("id-token: write"));
  assert.ok(
    deploy.includes(
      "uses: vercel/authenticate-cli-action@1d60c0e74a487523ecfe0345df7d8045e187d70a",
    ),
  );
  assert.ok(deploy.includes("team: team_9ASbHCL5Ry0pA0MsCySdjRWI"));
  assert.ok(
    deploy.includes("VERCEL_PROJECT_ID: prj_zL9jS7T8Ohal0SMglycjbLAlpoMl"),
  );
  assert.ok(deploy.includes('test -n "$VERCEL_TOKEN"'));
  assert.ok(deploy.includes('test "$VERCEL_ORG_ID" ='));
  assert.doesNotMatch(
    deploy,
    /secrets\.VERCEL_TOKEN|vars\.VERCEL_ORG_ID|vars\.VERCEL_PROJECT_ID/,
  );
  assert.doesNotMatch(deploy, /--token=/);
  assert.ok(deploy.includes("timeout-minutes: 30"));
});

test("secrets ficam restritos e o token OIDC é isolado dos testes de navegador", () => {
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

  const deploy = getJob(workflow, "deploy");
  assert.doesNotMatch(
    deploy,
    /secrets\.VERCEL_TOKEN|vars\.VERCEL_ORG_ID|vars\.VERCEL_PROJECT_ID/,
  );
  assert.doesNotMatch(deploy, /--token=/);
  assert.ok(
    getStep(
      deploy,
      "Autenticar Vercel CLI para deployment staged via GitHub OIDC",
    ).includes("vercel/authenticate-cli-action@1d60c0e74a487523ecfe0345df7d8045e187d70a"),
  );
  assert.ok(
    getStep(
      deploy,
      "Autenticar Vercel CLI novamente via GitHub OIDC para promoção",
    ).includes("vercel/authenticate-cli-action@1d60c0e74a487523ecfe0345df7d8045e187d70a"),
  );
  const cliInstallIndex = deploy.indexOf(
    "run: npm install --global vercel@latest",
  );
  const firstOidcIndex = deploy.indexOf(
    "Autenticar Vercel CLI para deployment staged via GitHub OIDC",
  );
  assert.ok(cliInstallIndex >= 0);
  assert.ok(firstOidcIndex > cliInstallIndex);

  const clearToken = getStep(
    deploy,
    "Remover token OIDC antes da suíte Playwright",
  );
  assert.ok(clearToken.includes('echo "VERCEL_TOKEN=" >> "$GITHUB_ENV"'));
  assert.doesNotMatch(
    getStep(deploy, "Executar suíte Playwright completa no deployment staged"),
    /VERCEL_TOKEN|VERCEL_ORG_ID|VERCEL_PROJECT_ID/,
  );

  const buildIndex = deploy.indexOf("run: vercel build");
  const cleanupIndex = deploy.indexOf("rm -f .vercel/.env*.local");
  const stageIndex = deploy.indexOf("vercel deploy --prebuilt --prod --skip-domain");
  const clearIndex = deploy.indexOf('echo "VERCEL_TOKEN="');
  const testIndex = deploy.indexOf("run: npm run test:e2e");
  const refreshIndex = deploy.indexOf(
    "Autenticar Vercel CLI novamente via GitHub OIDC para promoção",
  );
  const promoteIndex = deploy.indexOf('vercel promote "$DEPLOYMENT_URL"');
  assert.ok(cleanupIndex > buildIndex);
  assert.ok(stageIndex > cleanupIndex);
  assert.ok(clearIndex > stageIndex);
  assert.ok(testIndex > clearIndex);
  assert.ok(refreshIndex > testIndex);
  assert.ok(promoteIndex > refreshIndex);
});

test("a CI normal não aguarda mais um deploy Git automático da Vercel", () => {
  assert.ok(!buildWorkflow.includes("vercel-production-test:"));
  assert.ok(!buildWorkflow.includes("vercel-production-gate:"));
});

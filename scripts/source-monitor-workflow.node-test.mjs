import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(
  new URL("../.github/workflows/source-monitor.yml", import.meta.url),
  "utf8",
);

const writeGate =
  "github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && inputs.enable_database_writes == true";

function getStep(name) {
  const header = "      - name: " + name;
  const start = workflow.indexOf(header);
  assert.notEqual(start, -1, "Etapa não encontrada: " + name);
  const next = workflow.indexOf("\n      - name:", start + header.length);
  return workflow.slice(start, next === -1 ? workflow.length : next);
}

test("gravações no Supabase exigem acionamento manual com opt-in desmarcado por padrão", () => {
  assert.match(
    workflow,
    /workflow_dispatch:\n    inputs:\n      enable_database_writes:\n        description: "[^"]+"\n        required: false\n        default: false\n        type: boolean/,
  );
  assert.match(workflow, /push:\n    branches: \[main\]/);
  assert.match(workflow, /schedule:\n    - cron:/);
});

test("envio à fila administrativa só executa após opt-in manual explícito", () => {
  const step = getStep(
    "Enviar oportunidades detectadas para a fila administrativa",
  );
  assert.match(step, /if: .*github\.event_name == 'workflow_dispatch'/);
  assert.ok(step.includes(writeGate));
  assert.match(step, /run: npm run publish:discoveries/);
  assert.match(step, /SUPABASE_SERVICE_ROLE_KEY:/);
});

test("triagem automática só executa após opt-in manual explícito", () => {
  const step = getStep(
    "Triar e cadastrar automaticamente oportunidades confirmadas",
  );
  assert.ok(step.includes(writeGate));
  assert.match(step, /run: npm run auto:resolve/);
  assert.match(step, /SUPABASE_SERVICE_ROLE_KEY:/);
});

test("nenhuma outra etapa do workflow recebe a chave service_role", () => {
  assert.equal([...workflow.matchAll(/SUPABASE_SERVICE_ROLE_KEY:/g)].length, 2);
  assert.match(
    workflow,
    /Informar que as gravações no Supabase foram ignoradas[\s\S]*?somente leitura/,
  );
});
test("ignora a contagem de pendências quando a triagem é ignorada", () => {
  const guardedPendingCount =
    "steps.resolve.outcome == 'success' && steps.resolve.outputs.pending_count != '0'";
  assert.equal(workflow.split(guardedPendingCount).length - 1, 2);
});
test("mantém expressões do GitHub Actions sem escape literal", () => {
  assert.doesNotMatch(workflow, /\\\$\{\{/);
});

test(
  "instala dependências travadas antes de executar a suíte do monitor",
  () => {
    const installStep = getStep("Instalar dependências do projeto");
    const testsStep = getStep("Executar testes do monitor");
    const installIndex = workflow.indexOf(
      "Instalar dependências do projeto",
    );
    const testsIndex = workflow.indexOf("Executar testes do monitor");

    assert.match(installStep, /run: npm ci/);
    assert.match(testsStep, /run: npm run test:monitor/);
    assert.ok(installIndex >= 0 && testsIndex > installIndex);
  },
);

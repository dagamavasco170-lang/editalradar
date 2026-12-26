import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(
  new URL("../.github/workflows/source-monitor.yml", import.meta.url),
  "utf8",
);

test("instala dependências antes de executar os testes do monitor", () => {
  const installIndex = workflow.indexOf(
    "- name: Instalar dependências do projeto",
  );
  const testsIndex = workflow.indexOf("- name: Executar testes do monitor");
  assert.ok(installIndex >= 0);
  assert.ok(testsIndex > installIndex);
  assert.match(workflow.slice(installIndex, testsIndex), /run: npm ci/);
});

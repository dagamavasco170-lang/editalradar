import test from "node:test";
import assert from "node:assert/strict";
import { compareFieldWithOfficialSource } from "./audit-question-bank-text-quality.mjs";

const cases = [
  { name: "texto íntegro", database: "A Administração Pública deve observar os princípios constitucionais.", source: "A Administração Pública deve observar os princípios constitucionais.", expected: "exact_match" },
  { name: "negação alterada (mutação crítica)", database: "É permitido acumular os cargos nas condições previstas.", source: "É proibido acumular os cargos nas condições previstas.", expected: "content_mismatch_manual_review" },
  { name: "número alterado (mutação crítica)", database: "O prazo é de 30 dias para apresentação.", source: "O prazo é de 15 dias para apresentação.", expected: "content_mismatch_manual_review" },
  { name: "substituição de palavra", database: "A competência pertence ao município.", source: "A competência pertence ao estado.", expected: "content_mismatch_manual_review" },
  { name: "espaçamento alterado sem alteração de conteúdo", database: "AAdministraçãoPúblicadeveobservaralei.", source: "A Administração Pública deve observar a lei.", expected: "source_confirmed_whitespace_only" }
];

test("benchmark determinístico de integridade textual: casos conhecidos", () => {
  for (const scenario of cases) {
    const result = compareFieldWithOfficialSource(scenario.database, scenario.source);
    assert.equal(result.status, scenario.expected, scenario.name);
  }
});

test("mutações críticas nunca são classificadas como correção automática de espaços", () => {
  const criticalMutations = cases.filter(item => item.name.includes("crítica") || item.name === "substituição de palavra");
  for (const scenario of criticalMutations) {
    const result = compareFieldWithOfficialSource(scenario.database, scenario.source);
    assert.notEqual(result.status, "source_confirmed_whitespace_only", scenario.name);
    assert.equal(result.nonWhitespaceContentPreserved, false, scenario.name);
  }
});

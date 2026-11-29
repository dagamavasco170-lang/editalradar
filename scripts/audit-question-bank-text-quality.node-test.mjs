import test from "node:test";
import assert from "node:assert/strict";
import {
  compareFieldWithOfficialSource,
  findLexicalSignals,
  auditQuestionRecords
} from "./audit-question-bank-text-quality.mjs";

test("confirma correção quando apenas os espaços diferem da prova oficial", () => {
  const result = compareFieldWithOfficialSource(
    "ASecretariadeSegurançaPúblicacompeteporproverosuporte.",
    "A Secretaria de Segurança Pública compete por prover o suporte."
  );
  assert.equal(result.status, "source_confirmed_whitespace_only");
  assert.equal(result.nonWhitespaceContentPreserved, true);
  assert.equal(result.suggestedText, "A Secretaria de Segurança Pública compete por prover o suporte.");
});

test("não sugere correção automática quando letras ou conteúdo diferem", () => {
  const result = compareFieldWithOfficialSource(
    "O ato foi praticado pelo agente.",
    "O ato foi praticado pelo servidor."
  );
  assert.equal(result.status, "content_mismatch_manual_review");
  assert.equal(result.nonWhitespaceContentPreserved, false);
});

test("detector lexical gera sinais, mas não cria uma correção por conta própria", () => {
  const signals = findLexicalSignals("ASecretariadeSegurançaPúblicacompeteporproverosuporte.");
  assert.ok(signals.length > 0);
  assert.ok(signals[0].suggestedParts.length > 1);
});

test("a auditoria não aprova sinais lexicais quando não há PDF oficial", async () => {
  const questions = [{
    id: 10,
    prompt: "ASecretariadeSegurançaPúblicacompeteporproverosuporte.",
    options: [{ id: "a", text: "Alternativa válida e corretamente espaçada." }],
    explanation: "ASecretariadeSegurançaPúblicacompeteporproverosuporte.",
    published: true,
    origin: "ai_generated",
    review_status: "auto_approved"
  }];
  const report = await auditQuestionRecords(questions, []);
  assert.equal(report.summary.totalQuestions, 1);
  assert.equal(report.summary.questionsWithoutOfficialPdf, 1);
  assert.equal(report.findings[0].status, "no_official_pdf_source_manual_review");
  assert.ok(report.findings[0].lexicalSignals.some(signal => signal.field === "explanation"));
  assert.equal(report.summary.confirmedWhitespaceFields, 0);
});

test("só permite PDFs constantes do inventário auditável", async () => {
  const { getKnownOfficialPdfUrl } = await import("./audit-question-bank-text-quality.mjs");
  const official = "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf";
  assert.equal(getKnownOfficialPdfUrl(official), official);
  assert.equal(getKnownOfficialPdfUrl("https://evil.example/prova.pdf"), null);
  assert.equal(getKnownOfficialPdfUrl("https://conhecimento.fgv.br/sites/default/files/concursos/prova-nova.pdf"), null);
});

test("aceita apenas a origem Supabase do projeto EditalRadar", async () => {
  const { validateSupabaseBaseUrl } = await import("./audit-question-bank-text-quality.mjs");
  assert.equal(
    validateSupabaseBaseUrl("https://xrdtqbatynoofkjtjgeq.supabase.co").origin,
    "https://xrdtqbatynoofkjtjgeq.supabase.co"
  );
  assert.throws(() => validateSupabaseBaseUrl("https://evil.example"));
  assert.throws(() => validateSupabaseBaseUrl("http://xrdtqbatynoofkjtjgeq.supabase.co"));
});


// Benchmark inicial de mutações: o comparador deve separar alterações de layout
// (espaços) de alterações de conteúdo, sem aprovar automaticamente estas últimas.
test("benchmark de mutações textuais: conteúdo alterado exige revisão", () => {
  const reference = "A administração pública deve observar os princípios da legalidade e eficiência.";
  const mutations = [
    ["substituição de palavra", "A administração pública deve observar os princípios da legalidade e eficácia."],
    ["alteração numérica", "A administração pública deve observar os princípios da legalidade e eficiência em 2 etapas."],
    ["remoção de negação", "A administração pública deve observar os princípios da legalidade e eficiência.", "A administração pública não deve observar os princípios da legalidade e eficiência."],
    ["pontuação", "A administração pública deve observar os princípios da legalidade e eficiência!"],
    ["truncamento", "A administração pública deve observar os princípios da legalidade"],
    ["ordem alterada", "A eficiência e legalidade devem ser observadas pela administração pública."]
  ];
  for (const [mutation, candidate] of mutations) {
    const result = compareFieldWithOfficialSource(candidate, reference);
    assert.equal(result.status, "content_mismatch_manual_review", mutation);
    assert.equal(result.nonWhitespaceContentPreserved, false, mutation);
  }
});

test("benchmark de layout: somente espaços não é erro de conteúdo", () => {
  const reference = "A administração pública deve observar os princípios da legalidade e eficiência.";
  const candidate = "Aadministraçãopúblicadeveobservarosprincípiosdalegalidadeeeficiência.";
  const result = compareFieldWithOfficialSource(candidate, reference);
  assert.equal(result.status, "source_confirmed_whitespace_only");
  assert.equal(result.nonWhitespaceContentPreserved, true);
});

test("benchmark de conteúdo: alterações de negação, números e alternativas não são normalizadas", () => {
  const cases = [
    ["É permitido o acesso.", "Não é permitido o acesso."],
    ["O prazo é de 10 dias.", "O prazo é de 20 dias."],
    ["Alternativa A", "Alternativa B"],
    ["Art. 5º", "Art. 6º"]
  ];
  for (const [stored, official] of cases) {
    assert.equal(
      compareFieldWithOfficialSource(stored, official).status,
      "content_mismatch_manual_review",
      stored + " <> " + official
    );
  }
});

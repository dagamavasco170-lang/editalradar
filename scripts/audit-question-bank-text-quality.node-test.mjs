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

test("métricas contam campos de whitespace mesmo quando a questão também exige revisão", async () => {
  const question = { id: 77, prompt: "Texto", options: [], published: true };
  const importRow = {
    published_question_id: 77,
    source_document_sha256: "a".repeat(64),
    exam_pdf_url: "https://conhecimento.fgv.br/sites/default/files/concursos/b1101.pdf",
    source_page: 1,
    source_question_number: 1,
    status: "imported"
  };
  const report = await auditQuestionRecords([question], [importRow], {
    auditDocument: async (document, questionById) => ({
      report: { status: "completed", sourceMatchedQuestions: 1, questionsLocatedInSource: 1, locationCoverageRatio: 1, verifiedForCoverage: true, suggestions: 0, manualReviews: 1 },
      findings: [{
        questionId: 77,
        status: "manual_review_content_mismatch",
        confirmedWhitespaceFieldCount: 1,
        fieldFindings: [
          { field: "prompt", status: "source_confirmed_whitespace_only" },
          { field: "option", status: "content_mismatch_manual_review" }
        ]
      }]
    })
  });
  assert.equal(report.summary.confirmedWhitespaceFields, 1);
  assert.equal(report.summary.questionsWithConfirmedWhitespace, 1);
});

test("documento com baixa cobertura não conta como questão auditada com fonte", async () => {
  const question = { id: 88, prompt: "Texto", options: [], published: true };
  const importRow = {
    published_question_id: 88,
    source_document_sha256: "b".repeat(64),
    exam_pdf_url: "https://conhecimento.fgv.br/sites/default/files/concursos/b1101.pdf",
    source_page: 1,
    source_question_number: 1,
    status: "imported"
  };
  const report = await auditQuestionRecords([question], [importRow], {
    auditDocument: async () => ({
      report: { status: "completed_low_coverage", parsedQuestions: 10, questionsLocatedInSource: 0, locationCoverageRatio: 0, verifiedForCoverage: false, sourceMatchedQuestions: 0, suggestions: 0, manualReviews: 1 },
      findings: []
    })
  });
  assert.equal(report.summary.verifiedDocuments, 0);
  assert.equal(report.summary.documentsWithLowCoverage, 1);
  assert.equal(report.summary.questionsWithoutOfficialPdf, 1);
});

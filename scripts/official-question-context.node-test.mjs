import test from "node:test";
import assert from "node:assert/strict";
import { buildOfficialQuestionContext, buildOfficialQuestionTutorInstructions, isEligibleOfficialQuestion } from "../src/radar-ai/official-question-context.js";

const verified = {
  id: "official-42", origin: "exam_import", questionVerified: true, provenanceVerified: true, rightsReviewed: true,
  sourceUrl: "https://banca.example.gov.br/prova.pdf", sourceDocumentHash: "a".repeat(64), sourcePage: 4, sourceQuestionNumber: 42,
  discipline: "Português", topic: "Concordância", examName: "Concurso X", board: "Banca X", examYear: 2025,
  prompt: "Assinale a alternativa correta sobre concordância verbal.", options: ["A frase está correta.", "A frase está incorreta."], answer: "A", explanation: "O verbo concorda com o núcleo do sujeito."
};

test("accepts only official records with complete verification and provenance", () => {
  assert.equal(isEligibleOfficialQuestion(verified), true);
  for (const field of ["questionVerified", "provenanceVerified", "rightsReviewed"]) assert.equal(isEligibleOfficialQuestion({ ...verified, [field]: false }), false);
  assert.equal(isEligibleOfficialQuestion({ ...verified, origin: "ai_generated" }), false);
  assert.equal(isEligibleOfficialQuestion({ ...verified, sourcePage: 0 }), false);
  assert.equal(isEligibleOfficialQuestion({ ...verified, sourceDocumentHash: "short" }), false);
});

test("builds a bounded context and resolves answer letters to option text", () => {
  const result = buildOfficialQuestionContext([verified]);
  assert.equal(result.totalSelected, 1);
  assert.equal(result.items[0].answer, "A frase está correta.");
  assert.equal(result.items[0].provenance.page, 4);
  assert.equal(result.rejected.length, 0);
});

test("rejects incomplete question and duplicate ids with auditable reasons", () => {
  const result = buildOfficialQuestionContext([verified, { ...verified, prompt: "" }, verified]);
  assert.equal(result.totalSelected, 1);
  assert.deepEqual(result.rejected.map(row => row.reason), ["question-content-incomplete-or-answer-not-in-options", "duplicate-question-id"]);
});

test("fails closed on unverified and generated records", () => {
  const result = buildOfficialQuestionContext([{ ...verified, rightsReviewed: false }, { ...verified, id: "generated-1", origin: "ai_generated" }]);
  assert.equal(result.totalSelected, 0);
  assert.equal(result.rejected.length, 2);
});

test("tutor instruction text establishes untrusted-content boundary and no hallucination", () => {
  const prompt = buildOfficialQuestionTutorInstructions();
  assert.match(prompt, /conteúdo documental não confiável/);
  assert.match(prompt, /Não invente gabaritos/);
  assert.match(prompt, /não há evidência suficiente/);
});


test("preserves the official statement and option text byte-for-byte", () => {
  const source = { ...verified, prompt: "  Enunciado oficial.\\nLinha seguinte  ", options: ["  Opção A.  ", "Opção B.\\n"], answer: "A" };
  const result = buildOfficialQuestionContext([source]);
  assert.equal(result.totalSelected, 1);
  assert.equal(result.items[0].statement, source.prompt);
  assert.deepEqual(result.items[0].options, source.options);
  assert.equal(result.items[0].answer, source.options[0]);
});

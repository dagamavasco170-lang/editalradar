import test from "node:test";
import assert from "node:assert/strict";
import { evaluateEngineDocument } from "./evaluate-pdf-extractor-benchmark.mjs";

test("mede cobertura, ausências, duplicatas e alternativas sem publicar questões", () => {
  const pages = [{
    page: 1,
    text: [
      "1",
      "A respeito da primeira situação hipotética, assinale a alternativa correta.",
      "(A) A primeira alternativa apresenta uma proposição juridicamente adequada.",
      "(B) A segunda alternativa descreve uma proposição incorreta.",
      "(C) A terceira alternativa apresenta uma hipótese diversa.",
      "(D) A quarta alternativa contém uma interpretação incompatível.",
      "(E) A quinta alternativa está incorreta.",
      "2",
      "Considerando a segunda situação hipotética, assinale a alternativa correta.",
      "(A) A primeira alternativa apresenta uma proposição juridicamente adequada.",
      "(B) A segunda alternativa descreve uma proposição incorreta.",
      "(C) A terceira alternativa apresenta uma hipótese diversa.",
      "(D) A quarta alternativa contém uma interpretação incompatível.",
      "(E) A quinta alternativa está incorreta."
    ].join("\n")
  }];

  const result = evaluateEngineDocument({ expectedQuestions: 2, questionFormat: "multiple_choice" }, pages);

  assert.equal(result.uniqueQuestions, 2);
  assert.equal(result.coveragePercent, 100);
  assert.equal(result.completeOptionSets, 2);
  assert.equal(result.missing.length, 0);
  assert.equal(result.complete, true);
});

test("não considera completa uma extração com questão ausente ou alternativas incompletas", () => {
  const pages = [{
    page: 1,
    text: [
      "1",
      "Assinale a alternativa correta sobre o regime jurídico administrativo.",
      "(A) Primeira alternativa.",
      "(B) Segunda alternativa.",
      "(C) Terceira alternativa."
    ].join("\n")
  }];

  const result = evaluateEngineDocument({ expectedQuestions: 2, questionFormat: "multiple_choice" }, pages);

  assert.equal(result.uniqueQuestions, 1);
  assert.deepEqual(result.missing, [2]);
  assert.equal(result.completeOptionSets, 0);
  assert.equal(result.complete, false);

});

test("normaliza alternativas Docling em listas Markdown antes de avaliar opções", () => {
  const pages = [{
    page: 1,
    text: [
      "1",
      "Assinale a alternativa correta sobre a situação descrita no enunciado.",
      "- (A) Primeira alternativa com conteúdo suficientemente extenso.",
      "- (B) Segunda alternativa com conteúdo suficientemente extenso.",
      "- (C) Terceira alternativa com conteúdo suficientemente extenso.",
      "- (D) Quarta alternativa com conteúdo suficientemente extenso.",
      "- (E) Quinta alternativa com conteúdo suficientemente extenso.",
      "2",
      "Considere a segunda situação e escolha a alternativa correta.",
      "* (A) Primeira alternativa com conteúdo suficientemente extenso.",
      "* (B) Segunda alternativa com conteúdo suficientemente extenso.",
      "* (C) Terceira alternativa com conteúdo suficientemente extenso.",
      "* (D) Quarta alternativa com conteúdo suficientemente extenso.",
      "* (E) Quinta alternativa com conteúdo suficientemente extenso."
    ].join("\n")
  }];

  const result = evaluateEngineDocument({ expectedQuestions: 2, questionFormat: "multiple_choice" }, pages);

  assert.equal(result.uniqueQuestions, 2);
  assert.equal(result.coveragePercent, 100);
  assert.equal(result.completeOptionSets, 2);
  assert.deepEqual(result.missing, []);
  assert.equal(result.complete, true);
});


test("separa alternativas Docling inline A-E antes de avaliar a questão", () => {
  const pages = [{
    page: 1,
    text: [
      "1",
      "Enunciado completo com alternativas apresentadas em um único parágrafo. (A) Primeira alternativa com conteúdo suficientemente extenso. (B) Segunda alternativa com conteúdo suficientemente extenso. (C) Terceira alternativa com conteúdo suficientemente extenso. (D) Quarta alternativa com conteúdo suficientemente extenso.",
      "- (E) Quinta alternativa com conteúdo suficientemente extenso."
    ].join("\n")
  }];

  const result = evaluateEngineDocument(
    { expectedQuestions: 1, questionFormat: "multiple_choice" },
    pages
  );

  assert.equal(result.uniqueQuestions, 1);
  assert.equal(result.extractedQuestionRows, 1);
  assert.equal(result.completeOptionSets, 1);
  assert.deepEqual(result.missing, []);
  assert.equal(result.complete, true);
});

test("inclui dados dos candidatos rejeitados no relatório de avaliação", () => {
  const pages = [{
    page: 2,
    text: [
      "1",
      "Assinale.",
      "(A) Primeira alternativa com conteúdo suficientemente extenso.",
      "(B) Segunda alternativa com conteúdo suficientemente extenso.",
      "(C) Terceira alternativa com conteúdo suficientemente extenso.",
      "(D) Quarta alternativa com conteúdo suficientemente extenso.",
      "(E) Quinta alternativa com conteúdo suficientemente extenso."
    ].join("\n")
  }];

  const result = evaluateEngineDocument({ expectedQuestions: 1, questionFormat: "multiple_choice" }, pages);

  assert.equal(result.uniqueQuestions, 0);
  assert.equal(result.rejectedCandidates, 1);
  assert.ok(result.rejectedCandidateDetails.some(item =>
    item.page === 2 && item.questionNumber === 1 && item.rejectionReasons.includes("prompt_too_short")
  ));
});

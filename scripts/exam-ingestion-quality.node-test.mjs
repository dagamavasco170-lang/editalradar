import test from "node:test";
import assert from "node:assert/strict";
import { buildExamIngestionQualityReview } from "./exam-ingestion-quality.mjs";

test("marca páginas com pouco texto e dependência visual para revisão", () => {
  const review = buildExamIngestionQualityReview({
    pages: [{ page: 2, text: " " }, { page: 3, text: "Texto extraído com conteúdo suficiente para não ser considerado vazio." }],
    questions: [{ source_question_number: 1 }],
    diagnostics: [{ page: 3, questionNumber: 1, accepted: true, hasVisualDependency: true }]
  });
  assert.equal(review.status, "attention_required");
  assert.equal(review.autoPublishAllowed, false);
  assert.equal(review.humanReviewRequired, true);
  assert.ok(review.flags.some(flag => flag.code === "sparse_pages" && flag.pages.includes(2)));
  assert.ok(review.flags.some(flag => flag.code === "visual_dependency"));
});

test("sinaliza enunciados ou alternativas incompletos", () => {
  const review = buildExamIngestionQualityReview({
    pages: [{ page: 1, text: "Texto suficientemente longo para passar a análise de página." }],
    diagnostics: [{ page: 1, questionNumber: 4, accepted: false, rejectionReasons: ["option_count_out_of_range"] }]
  });
  assert.ok(review.flags.some(flag => flag.code === "incomplete_questions"));
});

test("sinaliza marcador numérico sem sequência de alternativas", () => {
  const review = buildExamIngestionQualityReview({
    pages: [{ page: 5, text: "Texto suficientemente longo para passar a análise de página." }],
    diagnostics: [{ page: 5, questionNumber: 7, accepted: false, rejectionReasons: ["no_following_option_sequence"] }]
  });
  assert.ok(review.flags.some(flag => flag.code === "incomplete_questions"));
});

test("compara questões extraídas com a quantidade esperada", () => {
  const review = buildExamIngestionQualityReview({
    pages: [{ page: 1, text: "Texto suficientemente longo para passar a análise de página." }],
    questions: [{ source_question_number: 1 }, { source_question_number: 3 }],
    expectedQuestionCount: 3
  });
  const gaps = review.flags.find(flag => flag.code === "question_number_gaps");
  assert.deepEqual(gaps.missingQuestionNumbers, [2]);
});

test("não inventa lacunas quando a quantidade esperada não foi informada", () => {
  const review = buildExamIngestionQualityReview({
    pages: [{ page: 1, text: "Texto suficientemente longo para passar a análise de página." }],
    questions: [{ source_question_number: 1 }, { source_question_number: 3 }]
  });
  assert.equal(review.status, "checks_passed");
  assert.equal(review.autoPublishAllowed, false);
  assert.equal(review.humanReviewRequired, true);
});

test("valores inválidos de quantidade esperada geram alerta", () => {
  const review = buildExamIngestionQualityReview({ expectedQuestionCount: 301 });
  assert.ok(review.flags.some(flag => flag.code === "invalid_expected_question_count"));
});

const INCOMPLETE_REASONS = new Set([
  "prompt_too_short",
  "prompt_too_long",
  "option_count_out_of_range",
  "duplicate_option_ids",
  "invalid_option_sequence",
  "suspicious_word_spacing",
  "no_following_option_sequence"
]);

/**
 * Produces deterministic quality signals for an imported exam.
 * A clean result is never publication approval: every manifest remains subject
 * to source-rights checks and human review.
 */
export function buildExamIngestionQualityReview({
  pages = [],
  questions = [],
  diagnostics = [],
  expectedQuestionCount = null,
  requireImageOcr = false
} = {}) {
  const flags = [];
  const sparsePages = pages
    .filter(page => String(page?.text ?? "").replace(/\s/gu, "").length < 40)
    .map(page => Number(page.page))
    .filter(Number.isInteger);

  if (sparsePages.length) {
    flags.push({
      code: "sparse_pages",
      count: sparsePages.length,
      pages: sparsePages,
      message: "Páginas com pouco texto extraído; conferir imagens, tabelas ou falha de OCR."
    });
  }

  const incompleteCandidates = diagnostics.filter(item =>
    Array.isArray(item?.rejectionReasons)
    && item.rejectionReasons.some(reason => INCOMPLETE_REASONS.has(reason))
  );
  if (incompleteCandidates.length) {
    flags.push({
      code: "incomplete_questions",
      count: incompleteCandidates.length,
      items: incompleteCandidates.map(item => ({
        page: Number(item.page) || null,
        questionNumber: Number(item.questionNumber) || null,
        reasons: item.rejectionReasons.filter(reason => INCOMPLETE_REASONS.has(reason))
      })),
      message: "Questões com enunciado, alternativas ou espaçamento incompletos foram excluídas da extração estruturada."
    });
  }

  const visualDependencies = diagnostics.filter(item => item?.hasVisualDependency);
  if (visualDependencies.length) {
    flags.push({
      code: "visual_dependency",
      count: visualDependencies.length,
      items: visualDependencies.map(item => ({
        page: Number(item.page) || null,
        questionNumber: Number(item.questionNumber) || null
      })),
      message: "Questões mencionam figura, imagem, gráfico, tabela, mapa ou material visual; verificar o PDF original."
    });
  }

  const pagesWithoutImageOcr = requireImageOcr ? pages
    .filter(page => page?.extractionMode !== "rendered_page_image_ocr" || page?.ocrUsed !== true) : []
    .map(page => Number(page.page))
    .filter(Number.isInteger);
  if (pagesWithoutImageOcr.length) {
    flags.push({
      code: "image_ocr_coverage_incomplete",
      count: pagesWithoutImageOcr.length,
      pages: pagesWithoutImageOcr,
      message: "Páginas sem transcrição comprovadamente originada de OCR das imagens renderizadas."
    });
  }

  const failedImageOcrPages = requireImageOcr ? pages
    .filter(page => page?.ocrFailed || !String(page?.text ?? "").trim()) : []
    .map(page => Number(page.page))
    .filter(Number.isInteger);
  if (failedImageOcrPages.length) {
    flags.push({
      code: "image_ocr_failed",
      count: failedImageOcrPages.length,
      pages: failedImageOcrPages,
      message: "Falha ou ausência de texto reconhecido em páginas renderizadas; revisão visual obrigatória."
    });
  }

  const lowConfidenceOcrPages = pages
    .filter(page => page?.ocrUsed && Number(page.ocrConfidence) < 92)
    .map(page => Number(page.page))
    .filter(Number.isInteger);
  if (lowConfidenceOcrPages.length) {
    flags.push({
      code: "low_confidence_ocr",
      count: lowConfidenceOcrPages.length,
      pages: lowConfidenceOcrPages,
      message: "OCR abaixo do limiar de confiança; revisão visual obrigatória."
    });
  }

  const count = Number(expectedQuestionCount);
  if (expectedQuestionCount !== null && expectedQuestionCount !== undefined && expectedQuestionCount !== "") {
    if (!Number.isInteger(count) || count < 1 || count > 300) {
      flags.push({
        code: "invalid_expected_question_count",
        count: 1,
        message: "A quantidade esperada de questões deve ser um inteiro entre 1 e 300."
      });
    } else {
      const found = new Set(questions
        .map(question => Number(question?.source_question_number))
        .filter(number => Number.isInteger(number) && number >= 1 && number <= count));
      const missing = Array.from({ length: count }, (_, index) => index + 1)
        .filter(number => !found.has(number));
      if (missing.length) {
        flags.push({
          code: "question_number_gaps",
          count: missing.length,
          missingQuestionNumbers: missing,
          message: "Há números esperados sem questão extraída; conferir caderno e gabarito definitivo."
        });
      }
    }
  }

  return {
    status: flags.length ? "attention_required" : "checks_passed",
    autoPublishAllowed: false,
    humanReviewRequired: true,
    extractedQuestionCount: questions.length,
    pageCount: pages.length,
    flags
  };
}

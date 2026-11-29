const RECOVERY_REASON_ACTIONS = Object.freeze({
  prompt_too_short: { priority: "high", action: "Conferir o enunciado completo no PDF e reimportar a página." },
  prompt_too_long: { priority: "medium", action: "Conferir limites entre questões e possíveis junções de texto." },
  option_count_out_of_range: { priority: "high", action: "Conferir todas as alternativas no PDF original." },
  duplicate_option_ids: { priority: "high", action: "Conferir rótulos duplicados e a sequência das alternativas." },
  invalid_option_sequence: { priority: "high", action: "Conferir a sequência de alternativas e a paginação." },
  suspicious_word_spacing: { priority: "high", action: "Revisar extração de texto e OCR da página." },
  no_following_option_sequence: { priority: "high", action: "Verificar se o enunciado foi cortado ou se as alternativas estão em outra página." }
});

const VISUAL_TERMS = /\b(?:figura|imagem|ilustra[cç][aã]o|gr[aá]fico|tabela|mapa|charge|tirinha|esquema|diagrama|fotografia)\b/iu;

/**
 * Converts parser diagnostics into a bounded, deterministic admin review queue.
 * This helper does not modify question text, answer keys, or publish records.
 */
export function buildQuestionRecoveryCandidates({ diagnostics = [], pages = [], limit = 100 } = {}) {
  const pageText = new Map(pages.map(page => [Number(page.page), String(page.text ?? "")]));
  const maxCandidates = Number.isInteger(limit) ? Math.max(0, Math.min(limit, 300)) : 100;
  const candidates = [];
  const seen = new Set();

  for (const diagnostic of diagnostics) {
    const page = Number(diagnostic?.page);
    const questionNumber = Number(diagnostic?.questionNumber);
    const reasons = Array.isArray(diagnostic?.rejectionReasons)
      ? [...new Set(diagnostic.rejectionReasons.filter(reason => typeof reason === "string"))]
      : [];
    const visualDependency = diagnostic?.hasVisualDependency === true
      || VISUAL_TERMS.test(String(diagnostic?.prompt ?? ""));
    const recognized = reasons.filter(reason => RECOVERY_REASON_ACTIONS[reason]);
    if (!visualDependency && recognized.length === 0) continue;
    const key = [page, questionNumber, ...recognized.sort(), visualDependency ? "visual" : ""].join(":");
    if (seen.has(key)) continue;
    seen.add(key);
    const priority = visualDependency || recognized.some(reason => RECOVERY_REASON_ACTIONS[reason].priority === "high")
      ? "high"
      : "medium";
    candidates.push({
      page: Number.isInteger(page) && page > 0 ? page : null,
      questionNumber: Number.isInteger(questionNumber) && questionNumber > 0 ? questionNumber : null,
      priority,
      visualDependency,
      reasons: recognized,
      actions: recognized.map(reason => RECOVERY_REASON_ACTIONS[reason].action),
      visualReviewRequired: visualDependency,
      pageTextAvailable: Number.isFinite(page) && pageText.has(page),
      sourcePageCharacterCount: Number.isFinite(page) ? (pageText.get(page) ?? "").length : 0,
      autoRecovered: false,
      autoPublished: false
    });
    if (candidates.length >= maxCandidates) break;
  }

  return {
    candidateCount: candidates.length,
    truncated: seen.size < diagnostics.length && candidates.length >= maxCandidates,
    candidates
  };
}

/**
 * Fixed domain boundary for the first Radar AI model: Brazilian public examinations.
 * Keeping this scope explicit prevents general-purpose examples entering its corpus.
 */
export const RADAR_AI_DOMAIN = Object.freeze({
  id: "public-exams-br",
  label: "Concursos públicos brasileiros",
  language: "pt-BR",
  jurisdiction: "BR",
});

export const RADAR_AI_EXAM_CONTEXTS = Object.freeze([
  "public-exam",
  "exam-board",
  "public-notice",
  "exam-question",
  "exam-syllabus",
  "study-preparation",
  "exam-relevant-legislation",
  "exam-current-affairs",
  "public-career",
]);

export function isSupportedExamContext(value) {
  return typeof value === "string" && RADAR_AI_EXAM_CONTEXTS.includes(value);
}

export function isRadarAiDomainExample(example) {
  return example?.domain === RADAR_AI_DOMAIN.id
    && isSupportedExamContext(example?.examContext);
}

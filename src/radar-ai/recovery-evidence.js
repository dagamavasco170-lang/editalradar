import { buildMisconceptionDiagnosis } from "../lib/tutor-intelligence.js";

const normalize = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const commandTerms = new Set([
  "incorreta",
  "incorreto",
  "exceto",
  "nao",
  "nunca",
  "apenas",
  "somente",
  "correta",
  "correto",
  "certo",
  "errado",
  "falsa",
  "falso",
  "verdadeira",
  "verdadeiro",
  "sempre",
  "salvo",
]);

/**
 * A failed AI request must never become the source of a recovery lesson.
 * Database questions require a validated generated explanation; local authored
 * questions may use their own registered explanation.
 */
export function resolveTeacherRecoveryExplanation({
  question = {},
  answerFeedback = null,
} = {}) {
  if (answerFeedback?.generatedExplanation === true) {
    return String(answerFeedback.explanation || "").trim();
  }
  if (!question.databaseId) {
    return String(question.explanation || "").trim();
  }
  return "";
}

/**
 * Keep only command words as clues. Arbitrary nouns from the prompt are not
 * evidence of the rule being tested and should not be presented as diagnosis.
 */
export function buildSafeMisconceptionDiagnosis(args = {}) {
  const diagnosis = buildMisconceptionDiagnosis(args);
  if (!diagnosis) return null;

  const promptTerms =
    String(args.question?.prompt || "").match(/\p{L}{4,}/gu) || [];
  const clues = [...new Set(promptTerms)]
    .filter((term) => commandTerms.has(normalize(term)))
    .slice(0, 2);

  return {
    ...diagnosis,
    clue: clues.length
      ? "termo do comando: " +
        clues.map((term) => term.toLocaleLowerCase("pt-BR")).join(", ")
      : "a regra ou definição que conecta o enunciado ao conceito cobrado",
  };
}

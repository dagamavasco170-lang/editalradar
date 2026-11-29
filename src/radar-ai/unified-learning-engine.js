/**
 * Unified learner engine: one canonical profile drives mastery, confidence,
 * recommendations and adaptive question selection.
 * Inputs are normalized question records and privacy-minimal attempts.
 */
import { buildLearningProfile } from "./learning-profile.js";
import {
  buildAdaptiveTutorState,
  selectAdaptiveQuestion,
  buildTutorNextStep,
} from "./adaptive-tutor.js";

const isValidQuestion = (question) =>
  question && typeof question === "object" && question.id && question.topicKey
  && Array.isArray(question.options) && Number.isInteger(question.answerIndex)
  && question.answerIndex >= 0 && question.answerIndex < question.options.length;

export function buildUnifiedLearningEngine({
  questions = [],
  attempts = [],
  now = new Date(),
  topicImportance = {},
} = {}) {
  const validQuestions = questions.filter(isValidQuestion);
  const validAttempts = attempts.filter((attempt) =>
    attempt && typeof attempt.topicKey === "string"
    && typeof attempt.correct === "boolean"
    && attempt.timestamp && Number.isFinite(Date.parse(attempt.timestamp))
  );
  // Keep malformed records in the canonical validator so they are reported,
  // rather than silently dropping them before rejectedAttempts is calculated.
  const profileInput = attempts.map((attempt) => {
    if (!attempt || typeof attempt !== "object") return attempt;
    return {
      ...attempt,
      subject: String(attempt.subject ?? attempt.discipline ?? "").trim() || "Não classificada",
    };
  });
  const profile = buildLearningProfile(profileInput, {
    now: new Date(now),
    topicImportance,
  });
  const tutorState = buildAdaptiveTutorState({
    questions: validQuestions,
    attempts: validAttempts,
    now,
    topicWeights: topicImportance,
  });
  const questionCountByTopic = new Map();
  for (const question of validQuestions) {
    questionCountByTopic.set(question.topicKey, (questionCountByTopic.get(question.topicKey) ?? 0) + 1);
  }
  const topics = profile.topics.map((topic) => ({
    ...topic,
    availableQuestions: questionCountByTopic.get(topic.topicKey) ?? 0,
    recommendation: profile.recommendations.find((item) => item.topicKey === topic.topicKey) ?? null,
  }));
  const recommendations = profile.recommendations.map((recommendation) => ({
    ...recommendation,
    availableQuestions: questionCountByTopic.get(recommendation.topicKey) ?? 0,
    actionable: (questionCountByTopic.get(recommendation.topicKey) ?? 0) > 0,
  }));
  return {
    now: new Date(now).toISOString(),
    topics,
    recommendations,
    nextStep: buildTutorNextStep(tutorState),
    nextQuestion: selectAdaptiveQuestion(tutorState),
    questionCountByTopic: Object.fromEntries(questionCountByTopic),
    rejectedAttempts: profile.rejectedAttempts,
    limitations: [
      ...profile.limitations,
      "O motor unificado consolida indicadores determinísticos; não é um modelo de IA treinado.",
      "A seleção de questão depende de gabaritos e classificações existentes e não valida sua correção.",
    ],
  };
}

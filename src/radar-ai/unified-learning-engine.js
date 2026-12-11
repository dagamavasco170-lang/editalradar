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
  question &&
  typeof question === "object" &&
  question.id &&
  question.topicKey &&
  Array.isArray(question.options) &&
  Number.isInteger(question.answerIndex) &&
  question.answerIndex >= 0 &&
  question.answerIndex < question.options.length;

const normalizeTopicImportance = (value) => {
  let source = {};
  if (value && typeof value === "object" && !Array.isArray(value)) {
    source = value;
  }

  return Object.fromEntries(
    Object.entries(source).map(([topicKey, rawValue]) => {
      let parsed = Number.NaN;

      if (typeof rawValue === "number") {
        parsed = rawValue;
      } else if (typeof rawValue === "string" && rawValue.trim()) {
        parsed = Number(rawValue);
      }

      const importance = Number.isFinite(parsed) ? parsed : 1;

      return [topicKey, Math.max(0.5, Math.min(2, importance))];
    }),
  );
};

export function buildUnifiedLearningEngine({
  questions = [],
  attempts = [],
  now = new Date(),
  topicImportance = {},
} = {}) {
  const normalizedTopicImportance = normalizeTopicImportance(topicImportance);
  const validQuestions = questions.filter(isValidQuestion);
  const validAttempts = attempts.filter(
    (attempt) =>
      attempt &&
      typeof attempt.topicKey === "string" &&
      typeof attempt.correct === "boolean" &&
      attempt.timestamp &&
      Number.isFinite(Date.parse(attempt.timestamp)),
  );
  // Keep malformed records in the canonical validator so they are reported,
  // rather than silently dropping them before rejectedAttempts is calculated.
  const profileInput = attempts.map((attempt) => {
    if (!attempt || typeof attempt !== "object") return attempt;

    return {
      ...attempt,
      subject:
        String(attempt.subject ?? attempt.discipline ?? "").trim() ||
        "Não classificada",
    };
  });
  const profile = buildLearningProfile(profileInput, {
    now: new Date(now),
    topicImportance: normalizedTopicImportance,
  });
  const tutorState = buildAdaptiveTutorState({
    questions: validQuestions,
    attempts: validAttempts,
    now,
    topicWeights: normalizedTopicImportance,
    learningProfile: profile,
  });
  const questionCountByTopic = new Map();
  const subjectByTopic = new Map();

  for (const question of validQuestions) {
    questionCountByTopic.set(
      question.topicKey,
      (questionCountByTopic.get(question.topicKey) ?? 0) + 1,
    );

    if (!subjectByTopic.has(question.topicKey)) {
      subjectByTopic.set(
        question.topicKey,
        String(question.subject ?? "Não classificada").trim() ||
          "Não classificada",
      );
    }
  }

  const profileTopicByKey = new Map(
    profile.topics.map((topic) => [topic.topicKey, topic]),
  );
  const recommendationByKey = new Map(
    profile.recommendations.map((item) => [item.topicKey, item]),
  );
  // Include catalog topics with no attempts. They are diagnostic opportunities,
  // not evidence of weakness or mastery, and must not disappear from the plan.
  for (const [topicKey] of questionCountByTopic) {
    if (profileTopicByKey.has(topicKey)) continue;

    const subject = subjectByTopic.get(topicKey) ?? "Não classificada";
    const importance = normalizedTopicImportance[topicKey] ?? 1;

    profileTopicByKey.set(topicKey, {
      topicKey,
      subject,
      totalAttempts: 0,
      recentAttempts: 0,
      weightedAccuracy: null,
      confidence: "low",
      mastery: "insufficient-data",
      daysSinceLastAttempt: null,
      errorCounts: {},
    });
    recommendationByKey.set(topicKey, {
      topicKey,
      subject,
      priority: Number(Math.min(2, 1.25 * importance).toFixed(4)),
      action: "diagnostic-practice",
      rationale:
        "Este assunto ainda não tem respostas registradas: comece com um bloco diagnóstico antes de concluir sobre domínio.",
      coldStart: true,
    });
  }

  const topics = [...profileTopicByKey.values()]
    .map((topic) => ({
      ...topic,
      availableQuestions: questionCountByTopic.get(topic.topicKey) ?? 0,
      recommendation: recommendationByKey.get(topic.topicKey) ?? null,
    }))
    .sort((a, b) => a.topicKey.localeCompare(b.topicKey));

  const recommendations = [...recommendationByKey.values()]
    .map((recommendation) => ({
      ...recommendation,
      availableQuestions:
        questionCountByTopic.get(recommendation.topicKey) ?? 0,
      actionable: (questionCountByTopic.get(recommendation.topicKey) ?? 0) > 0,
    }))
    .sort(
      (a, b) =>
        b.priority - a.priority || a.topicKey.localeCompare(b.topicKey),
    );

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

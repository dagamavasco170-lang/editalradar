import { buildUnifiedLearningEngine } from "./unified-learning-engine.js";
import {
  buildTopicMastery,
  buildWeeklyStudyProgress,
} from "../lib/topic-mastery.js";
import {
  buildAdaptiveStudySessions,
  buildDailyAdaptiveGoals,
} from "../lib/adaptive-study-plan.js";

const normalizeTopic = (value) => String(value ?? "Geral").trim();
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * Converts existing question-bank history into the learner engine's topic-level events.
 */
export function toRadarLearningAttempts({
  attempts = [],
  questions = [],
} = {}) {
  const questionById = new Map(
    questions.map((question) => [String(question.id), question]),
  );
  return attempts.flatMap((attempt) => {
    if (
      !attempt ||
      typeof attempt.questionId === "undefined" ||
      typeof attempt.correct !== "boolean"
    )
      return [];
    const question = questionById.get(String(attempt.questionId));
    if (!question) return [];
    const topic = normalizeTopic(question.topic || question.discipline);
    const subject = normalizeTopic(question.discipline || "Outras");
    const timestamp = attempt.at || attempt.timestamp;
    return [
      {
        questionId: String(attempt.questionId),
        topicKey: subject + "::" + topic,
        subject,
        correct: attempt.correct,
        timestamp,
        errorType: attempt.correct ? undefined : "unknown",
        responseTimeMs: attempt.responseTimeMs,
      },
    ];
  });
}

/**
 * Derives a bounded importance signal from how often a topic occurs in the active bank.
 */
export function deriveTopicImportance(questions = []) {
  const counts = new Map();
  for (const question of questions) {
    const key =
      (question.discipline || "Outras") +
      "::" +
      normalizeTopic(question.topic || question.discipline);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const max = Math.max(1, ...counts.values());
  return Object.fromEntries(
    [...counts].map(([key, count]) => [
      key,
      clamp(0.75 + (count / max) * 1.25, 0.75, 2),
    ]),
  );
}

/**
 * Adapts the existing bank schema to the canonical engine without changing
 * persisted question or attempt records. Questions without a usable answer key
 * are excluded from selection, while their attempts remain part of profile validation.
 */
export function buildRadarLearningInsights({
  attempts = [],
  questions = [],
  now = new Date(),
  studyPlan = {},
} = {}) {
  const learningAttempts = toRadarLearningAttempts({ attempts, questions });
  const engineQuestions = questions.flatMap((question) => {
    if (!question || !question.id || !Array.isArray(question.options))
      return [];
    const answerIndex = question.options.findIndex(
      (option) => Array.isArray(option) && option[1] === question.answer,
    );
    if (answerIndex < 0) return [];
    const subject = normalizeTopic(question.discipline || "Outras");
    const topic = normalizeTopic(question.topic || question.discipline);
    return [
      {
        id: String(question.id),
        topicKey: subject + "::" + topic,
        options: question.options,
        answerIndex,
        subject,
      },
    ];
  });
  const engine = buildUnifiedLearningEngine({
    questions: engineQuestions,
    attempts: learningAttempts,
    now,
    topicImportance: deriveTopicImportance(questions),
  });
  // Preserve the existing question-level mastery and spaced-review semantics,
  // while exposing learner signals through one stable integration contract.
  const canonicalTopicByKey = new Map(
    engine.topics.map((topic) => [topic.topicKey, topic]),
  );
  const topicMastery = buildTopicMastery({
    questions,
    attempts,
    now: new Date(now).getTime(),
  }).map((topic) => {
    const canonical = canonicalTopicByKey.get(
      topic.discipline + "::" + topic.topic,
    );
    return {
      ...topic,
      learningMastery: canonical?.mastery ?? "insufficient-data",
      learningConfidence: canonical?.confidence ?? "low",
      learningEvidenceCount: canonical?.totalAttempts ?? 0,
    };
  });
  const weeklyStudyProgress = buildWeeklyStudyProgress({
    attempts,
    now: new Date(now).getTime(),
  });
  const days = Array.isArray(studyPlan.days) ? studyPlan.days : [];
  const studySessions = buildAdaptiveStudySessions({
    subjects: Array.isArray(studyPlan.subjects) ? studyPlan.subjects : [],
    questions,
    attempts,
    mastery: topicMastery,
    hours: studyPlan.hours ?? 10,
    days,
    learningProfile: engine,
  });
  const dailyGoals = buildDailyAdaptiveGoals({ sessions: studySessions, days });
  return {
    ...engine,
    topicMastery,
    weeklyStudyProgress,
    studySessions,
    dailyGoals,
  };
}

/**
 * Selects the next existing question using tutor plan scores and learning-profile priorities.
 */
export function selectQuestionWithLearningProfile({
  currentQuestionId,
  plan = [],
  filteredQuestions = [],
  learningProfile = {},
} = {}) {
  const filteredIds = new Set(
    filteredQuestions.map((question) => String(question.id)),
  );
  const topicPriority = new Map(
    (learningProfile.recommendations || []).map((item) => [
      item.topicKey,
      item.priority,
    ]),
  );
  const candidatePlan = plan.filter(
    (item) =>
      String(item.id) !== String(currentQuestionId) &&
      filteredIds.has(String(item.id)),
  );
  if (!candidatePlan.length) return null;
  const byId = new Map(
    filteredQuestions.map((question) => [String(question.id), question]),
  );
  return (
    candidatePlan.sort((a, b) => {
      const topicA = byId.get(String(a.id));
      const topicB = byId.get(String(b.id));
      const keyA =
        (topicA?.discipline || "Outras") +
        "::" +
        normalizeTopic(topicA?.topic || topicA?.discipline);
      const keyB =
        (topicB?.discipline || "Outras") +
        "::" +
        normalizeTopic(topicB?.topic || topicB?.discipline);
      return (
        (topicPriority.get(keyB) || 0) - (topicPriority.get(keyA) || 0) ||
        (Number(b.score) || 0) - (Number(a.score) || 0)
      );
    })[0]?.id ?? null
  );
}

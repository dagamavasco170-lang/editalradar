/**
 * Single entry point for the deterministic learner model used by Radar AI.
 * Existing feature-specific APIs remain available; this composes them without
 * persisting additional learner data or changing their input contracts.
 */
import { buildAdaptiveTutorState, buildTutorNextStep, selectAdaptiveQuestion } from "./adaptive-tutor.js";
import { buildAdaptiveStudySessions } from "../lib/adaptive-study-plan.js";

export function buildLearnerIntelligence({
  questions = [],
  attempts = [],
  now = new Date(),
  topicWeights = {},
  studyPlan = null,
} = {}) {
  const adaptiveState = buildAdaptiveTutorState({ questions, attempts, now, topicWeights });
  const learningProfile = adaptiveState.learningProfile;
  const nextStep = buildTutorNextStep(adaptiveState);
  const nextQuestion = selectAdaptiveQuestion(adaptiveState, {
    topicKey: nextStep?.topicKey ?? null,
  });
  const studySessions = studyPlan && typeof studyPlan === "object"
    ? buildAdaptiveStudySessions({
      ...studyPlan,
      questions: studyPlan.questions ?? questions,
      attempts: studyPlan.attempts ?? attempts,
      learningProfile,
    })
    : null;

  return {
    learningProfile,
    recommendations: learningProfile.recommendations,
    nextStep,
    nextQuestion,
    studySessions,
    adaptiveState,
  };
}

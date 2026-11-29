import { describe, expect, it } from "vitest";
import { buildLearnerIntelligence } from "./learner-intelligence.js";

const questions = [
  { id: "q-weak", subject: "Direito Administrativo", topicKey: "legalidade", options: ["A", "B"], answerIndex: 0 },
  { id: "q-strong", subject: "Português", topicKey: "crase", options: ["A", "B"], answerIndex: 1 },
];
const attempts = (topicKey, correct, subject) => correct.map((value, index) => ({
  questionId: `old-${topicKey}-${index}`, topicKey, subject, correct: value,
  timestamp: new Date(Date.UTC(2026, 10, 1 + index)).toISOString(),
}));

describe("unified learner intelligence", () => {
  it("uses one canonical mastery profile for adaptive selection and next steps", () => {
    const result = buildLearnerIntelligence({
      questions,
      attempts: [
        ...attempts("legalidade", [false, false, false, false, false, false], "Direito Administrativo"),
        ...attempts("crase", [true, true, true, true, true, true], "Português"),
      ],
      now: new Date("2026-11-10T00:00:00Z"),
    });

    const weak = result.learningProfile.topics.find((topic) => topic.topicKey === "legalidade");
    const adaptive = result.adaptiveState.topicMap.legalidade;
    expect(weak.mastery).toBe("needs-review");
    expect(adaptive.mastery).toBe(weak.mastery);
    expect(adaptive.accuracy).toBe(weak.weightedAccuracy);
    expect(result.nextStep.topicKey).toBe("legalidade");
    expect(result.nextQuestion.id).toBe("q-weak");
  });

  it("keeps sparse evidence uncertain and produces an optional study plan", () => {
    const result = buildLearnerIntelligence({
      questions,
      attempts: attempts("legalidade", [true, false], "Direito Administrativo"),
      now: new Date("2026-11-10T00:00:00Z"),
      studyPlan: { subjects: ["Direito Administrativo", "Português"], hours: 2, days: ["Seg"] },
    });

    expect(result.learningProfile.topics[0].mastery).toBe("insufficient-data");
    expect(result.learningProfile.topics[0].confidence).toBe("low");
    expect(result.studySessions.reduce((sum, session) => sum + session.minutes, 0)).toBe(120);
  });

  it("returns no recommendation when the question bank has no topics", () => {
    const result = buildLearnerIntelligence();
    expect(result.nextStep).toBeNull();
    expect(result.nextQuestion).toBeNull();
    expect(result.studySessions).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { buildUnifiedLearningEngine } from "./unified-learning-engine.js";

const questions = [
  {
    id: "q1",
    subject: "Direito",
    topicKey: "legalidade",
    options: ["A", "B"],
    answerIndex: 0,
  },
  {
    id: "q2",
    subject: "Direito",
    topicKey: "legalidade",
    options: ["A", "B"],
    answerIndex: 1,
  },
  {
    id: "q3",
    subject: "Português",
    topicKey: "crase",
    options: ["A", "B"],
    answerIndex: 0,
  },
];
const attempts = Array.from({ length: 5 }, (_, index) => ({
  questionId: "past-" + index,
  subject: "Direito",
  topicKey: "legalidade",
  correct: false,
  timestamp: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
}));

describe("unified learning engine", () => {
  it("uses one learner profile to expose mastery and actionable recommendations", () => {
    const result = buildUnifiedLearningEngine({
      questions,
      attempts,
      now: new Date("2026-01-10T00:00:00Z"),
    });

    expect(
      result.topics.find((topic) => topic.topicKey === "legalidade").mastery,
    ).toBe("needs-review");
    expect(
      result.recommendations.find((item) => item.topicKey === "legalidade")
        .action,
    ).toBe("targeted-review");
    expect(
      result.recommendations.find((item) => item.topicKey === "legalidade")
        .actionable,
    ).toBe(true);
    expect(result.nextQuestion?.topicKey).toBe("legalidade");
  });

  it("excludes attempts rejected by the canonical validator from adaptive signals", () => {
    const malformedAttempts = [
      {
        topicKey: "legalidade",
        subject: "Direito",
        correct: true,
        timestamp: "2026-01-09T00:00:00.000Z",
        responseTimeMs: -1,
      },
      {
        topicKey: "   ",
        subject: "Direito",
        correct: true,
        timestamp: "2026-01-09T00:00:00.000Z",
      },
    ];

    const result = buildUnifiedLearningEngine({
      questions,
      attempts: malformedAttempts,
      now: new Date("2026-01-10T00:00:00Z"),
    });
    const cleanResult = buildUnifiedLearningEngine({
      questions,
      attempts: [],
      now: new Date("2026-01-10T00:00:00Z"),
    });

    expect(result.rejectedAttempts).toHaveLength(2);
    expect(
      result.topics.find((topic) => topic.topicKey === "legalidade"),
    ).toMatchObject({
      totalAttempts: 0,
      mastery: "insufficient-data",
    });
    expect(result.nextStep).toEqual(cleanResult.nextStep);
  });

  it("keeps sparse evidence explicitly insufficient and rejects malformed attempts", () => {
    const result = buildUnifiedLearningEngine({
      questions,
      attempts: [
        {
          topicKey: "crase",
          subject: "Português",
          correct: true,
          timestamp: "bad-date",
        },
      ],
      now: new Date("2026-01-10T00:00:00Z"),
    });

    expect(result.topics).toHaveLength(2);
    expect(result.rejectedAttempts).toHaveLength(1);
    expect(
      result.topics.find((topic) => topic.topicKey === "crase"),
    ).toMatchObject({
      totalAttempts: 0,
      weightedAccuracy: null,
      mastery: "insufficient-data",
      confidence: "low",
    });
    expect(
      result.recommendations.find((item) => item.topicKey === "crase"),
    ).toMatchObject({
      action: "diagnostic-practice",
      coldStart: true,
      actionable: true,
    });
    expect(result.nextQuestion).toBeTruthy();
  });

  it("ranks unattempted catalog topics as diagnostic practice without inventing accuracy", () => {
    const result = buildUnifiedLearningEngine({
      questions: [
        {
          id: "new-topic",
          subject: "Português",
          topicKey: "crase",
          options: ["A", "B"],
          answerIndex: 0,
        },
      ],
      attempts: [],
      now: new Date("2026-01-10T00:00:00Z"),
    });

    expect(result.topics).toHaveLength(1);
    expect(result.topics[0]).toMatchObject({
      topicKey: "crase",
      totalAttempts: 0,
      weightedAccuracy: null,
      mastery: "insufficient-data",
    });
    expect(result.recommendations[0]).toMatchObject({
      topicKey: "crase",
      action: "diagnostic-practice",
      coldStart: true,
      actionable: true,
      availableQuestions: 1,
    });
    expect(result.nextStep?.action).toBe("diagnostic-practice");
  });

  it("does not claim actionable practice when a topic has no available questions", () => {
    const result = buildUnifiedLearningEngine({
      questions: [],
      attempts: [
        {
          topicKey: "empty",
          subject: "Direito",
          correct: false,
          timestamp: "2026-01-01T00:00:00Z",
        },
      ],
      now: new Date("2026-01-10T00:00:00Z"),
    });

    expect(result.recommendations[0].actionable).toBe(false);
    expect(result.nextQuestion).toBeNull();
  });

  it("returns deterministic output for equivalent inputs", () => {
    const input = {
      questions,
      attempts,
      now: new Date("2026-01-10T00:00:00Z"),
    };

    expect(buildUnifiedLearningEngine(input)).toEqual(
      buildUnifiedLearningEngine(input),
    );
  });

  it("keeps priorities finite when topic importance contains invalid values", () => {
    const result = buildUnifiedLearningEngine({
      questions,
      attempts,
      now: new Date("2026-01-10T00:00:00Z"),
      topicImportance: {
        legalidade: Number.NaN,
        crase: "not-a-number",
        ignored: Infinity,
      },
    });

    expect(
      result.recommendations.every((item) => Number.isFinite(item.priority)),
    ).toBe(true);
    expect(
      result.recommendations.find((item) => item.topicKey === "legalidade")
        .priority,
    ).toBe(1.1667);
    expect(
      result.recommendations.find((item) => item.topicKey === "crase").priority,
    ).toBe(1.25);
    expect(result.recommendations.map((item) => item.topicKey)).toEqual([
      "crase",
      "legalidade",
    ]);
  });

  it("accepts missing or non-object importance configuration safely", () => {
    for (const topicImportance of [null, [], "invalid"]) {
      const result = buildUnifiedLearningEngine({
        questions,
        attempts: [],
        now: new Date("2026-01-10T00:00:00Z"),
        topicImportance,
      });

      expect(
        result.recommendations.every((item) => Number.isFinite(item.priority)),
      ).toBe(true);
    }
  });
});

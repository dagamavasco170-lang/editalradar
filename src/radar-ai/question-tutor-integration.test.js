import { describe, expect, it } from "vitest";
import {
  buildRadarLearningInsights,
  deriveTopicImportance,
  selectQuestionWithLearningProfile,
  toRadarLearningAttempts,
} from "./question-tutor-integration.js";

const questions = [
  {
    id: "q1",
    discipline: "Português",
    topic: "Crase",
    options: [
      ["A", "a"],
      ["B", "b"],
    ],
    answer: "a",
  },
  {
    id: "q2",
    discipline: "Português",
    topic: "Crase",
    options: [
      ["A", "a"],
      ["B", "b"],
    ],
    answer: "a",
  },
  {
    id: "q3",
    discipline: "Português",
    topic: "Concordância",
    options: [
      ["A", "a"],
      ["B", "b"],
    ],
    answer: "a",
  },
  {
    id: "q4",
    discipline: "Direito",
    topic: "Legalidade",
    options: [
      ["A", "a"],
      ["B", "b"],
    ],
    answer: "a",
  },
];
const attempts = [
  { questionId: "q1", correct: false, at: "2026-11-01T12:00:00Z" },
  { questionId: "q2", correct: false, at: "2026-11-02T12:00:00Z" },
  { questionId: "q1", correct: true, at: "2026-11-03T12:00:00Z" },
];

describe("Radar AI question/tutor integration", () => {
  it("converts question attempts into topic events with stable keys", () => {
    const converted = toRadarLearningAttempts({ attempts, questions });
    expect(converted).toHaveLength(3);
    expect(converted[0]).toMatchObject({
      topicKey: "Português::Crase",
      subject: "Português",
      correct: false,
    });
    expect(
      toRadarLearningAttempts({
        attempts: [
          ...attempts,
          {
            questionId: "missing",
            correct: false,
            at: "2026-11-04T12:00:00Z",
          },
        ],
        questions,
      }),
    ).toHaveLength(3);
  });

  it("uses the same trimmed topic identity for history, importance and mastery", () => {
    const paddedQuestions = [
      { ...questions[0], discipline: " Português ", topic: " Crase " },
      { ...questions[1], discipline: "Português", topic: "Crase" },
    ];
    const paddedAttempts = [
      { questionId: "q1", correct: true, at: "2026-11-01T12:00:00Z" },
      { questionId: "q2", correct: false, at: "2026-11-02T12:00:00Z" },
    ];

    expect(
      toRadarLearningAttempts({ attempts: paddedAttempts, questions: paddedQuestions }).map(
        (attempt) => attempt.topicKey,
      ),
    ).toEqual(["Português::Crase", "Português::Crase"]);
    expect(deriveTopicImportance(paddedQuestions)).toHaveProperty("Português::Crase", 2);

    const insights = buildRadarLearningInsights({
      attempts: paddedAttempts,
      questions: paddedQuestions,
      now: new Date("2026-11-03T12:00:00Z"),
    });
    expect(insights.topicMastery).toHaveLength(1);
    expect(insights.topicMastery[0]).toMatchObject({
      discipline: "Português",
      topic: "Crase",
      learningEvidenceCount: 2,
    });
  });

  it("ranks topics by frequency with bounded importance", () => {
    const importance = deriveTopicImportance(questions);
    expect(importance["Português::Crase"]).toBeGreaterThan(
      importance["Português::Concordância"],
    );
    expect(
      Object.values(importance).every((value) => value >= 0.75 && value <= 2),
    ).toBe(true);
  });

  it("produces learning profile from bank attempt history", () => {
    const profile = buildRadarLearningInsights({
      attempts,
      questions,
      now: new Date("2026-11-05T12:00:00Z"),
    });
    expect(
      profile.topics.find((topic) => topic.topicKey === "Português::Crase"),
    ).toMatchObject({
      totalAttempts: 3,
      mastery: "insufficient-data",
    });
    expect(profile.recommendations[0].topicKey).toBe("Português::Crase");
  });

  it("exposes actionable recommendations and tutor selection from the unified engine", () => {
    const engine = buildRadarLearningInsights({
      attempts,
      questions,
      now: new Date("2026-11-05T12:00:00Z"),
    });
    const crase = engine.recommendations.find(
      (item) => item.topicKey === "Português::Crase",
    );
    expect(crase).toMatchObject({ availableQuestions: 2, actionable: true });
    expect(engine.questionCountByTopic["Português::Crase"]).toBe(2);
    expect(engine.nextStep).toMatchObject({ topicKey: "Português::Crase" });
    expect(["q3", "q4"]).toContain(engine.nextQuestion?.id);
    expect(engine.limitations).toContain(
      "O motor unificado consolida indicadores determinísticos; não é um modelo de IA treinado.",
    );
  });

  it("selects the next filtered question from the most prioritized learning topic", () => {
    const profile = {
      recommendations: [
        { topicKey: "Direito::Legalidade", priority: 1.9 },
        { topicKey: "Português::Crase", priority: 0.9 },
      ],
    };
    const plan = [
      { id: "q2", score: 50 },
      { id: "q4", score: 40 },
      { id: "q3", score: 60 },
    ];
    expect(
      selectQuestionWithLearningProfile({
        currentQuestionId: "q1",
        plan,
        filteredQuestions: questions,
        learningProfile: profile,
      }),
    ).toBe("q4");
  });

  it("feeds adaptive study sessions from the canonical profile instead of last-attempt recalculation", () => {
    const now = new Date("2026-12-02T12:00:00Z");
    const bank = [
      {
        id: "pt",
        discipline: "Português",
        topic: "Crase",
        options: [
          ["A", "a"],
          ["B", "b"],
        ],
        answer: "a",
      },
      {
        id: "law",
        discipline: "Direito",
        topic: "Legalidade",
        options: [
          ["A", "a"],
          ["B", "b"],
        ],
        answer: "a",
      },
    ];
    const history = [
      ...Array.from({ length: 10 }, (_, index) => ({
        questionId: "pt",
        correct: index < 9,
        at: new Date(Date.UTC(2026, 10, 20 + index)).toISOString(),
      })),
      ...Array.from({ length: 10 }, (_, index) => ({
        questionId: "law",
        correct: index === 9,
        at: new Date(Date.UTC(2026, 10, 20 + index)).toISOString(),
      })),
    ];
    const engine = buildRadarLearningInsights({
      attempts: history,
      questions: bank,
      now,
      studyPlan: {
        subjects: ["Português", "Direito"],
        hours: 4,
        days: ["Seg"],
      },
    });
    const bySubject = Object.fromEntries(
      engine.studySessions.map((session) => [session.subject, session]),
    );
    expect(
      engine.topics.find((topic) => topic.subject === "Português")
        .weightedAccuracy,
    ).toBeGreaterThan(0.8);
    expect(
      engine.topics.find((topic) => topic.subject === "Direito")
        .weightedAccuracy,
    ).toBeLessThan(0.2);
    expect(bySubject.Português.accuracy).toBeGreaterThan(
      bySubject.Direito.accuracy,
    );
    expect(bySubject.Direito.minutes).toBeGreaterThan(
      bySubject.Português.minutes,
    );
    expect(
      engine.studySessions.reduce((sum, session) => sum + session.minutes, 0),
    ).toBe(240);
  });

  it("uses canonical mastery when legacy per-question mastery overstates sparse evidence", () => {
    const sparseHistory = [
      { questionId: "q1", correct: true, at: "2026-11-04T12:00:00Z" },
      { questionId: "q2", correct: true, at: "2026-11-04T13:00:00Z" },
    ];
    const profile = buildRadarLearningInsights({
      attempts: sparseHistory,
      questions,
      now: new Date("2026-11-05T12:00:00Z"),
    });
    const crase = profile.topicMastery.find((topic) => topic.topic === "Crase");
    expect(crase).toMatchObject({
      mastery: "strong",
      learningMastery: "insufficient-data",
      learningConfidence: "low",
      learningEvidenceCount: 2,
    });
  });

  it("exposes mastery, weekly progress and adaptive sessions from the unified learning contract", () => {
    const engine = buildRadarLearningInsights({
      attempts,
      questions,
      now: new Date("2026-11-05T12:00:00Z"),
      studyPlan: {
        subjects: ["Português", "Direito"],
        hours: 2,
        days: ["Seg", "Ter"],
      },
    });
    expect(
      engine.topicMastery.find((topic) => topic.topic === "Crase"),
    ).toMatchObject({ attempts: 2, correct: 1, wrong: 1 });
    expect(
      engine.weeklyStudyProgress.reduce((sum, day) => sum + day.attempts, 0),
    ).toBe(3);
    expect(
      engine.studySessions.reduce((sum, session) => sum + session.minutes, 0),
    ).toBe(120);
    expect(engine.dailyGoals).toHaveLength(2);
    expect(engine.dailyGoals.reduce((sum, goal) => sum + goal.minutes, 0)).toBe(
      120,
    );
  });
});

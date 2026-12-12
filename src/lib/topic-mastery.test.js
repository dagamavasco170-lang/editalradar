import { describe, expect, it } from "vitest";
import {
  buildTopicMastery,
  buildWeeklyStudyProgress,
} from "./topic-mastery.js";

const questions = [
  { id: "a", discipline: "Português", topic: "Crase" },
  { id: "b", discipline: "Português", topic: "Crase" },
  { id: "c", discipline: "Direito", topic: "Princípios" },
];
describe("domínio por assunto e revisão espaçada", () => {
  it("classifica assuntos e agenda revisões conforme desempenho", () => {
    const now = Date.parse("2026-11-26T12:00:00Z");
    const result = buildTopicMastery({
      questions,
      now,
      attempts: [
        { questionId: "a", correct: true, at: "2026-11-25T12:00:00Z" },
        { questionId: "b", correct: false, at: "2026-11-25T12:00:00Z" },
      ],
    });
    expect(result.find((row) => row.topic === "Crase")).toMatchObject({
      attempts: 2,
      accuracy: 50,
      mastery: "developing",
      intervalDays: 1,
      due: true,
    });
    expect(result.find((row) => row.topic === "Princípios")).toMatchObject({
      mastery: "starting",
      unanswered: 1,
      due: true,
    });
  });
  it("agrupa assuntos com espaços inconsistentes na mesma identidade", () => {
    const result = buildTopicMastery({
      questions: [
        { id: "a", discipline: " Português ", topic: " Crase " },
        { id: "b", discipline: "Português", topic: "Crase" },
      ],
      attempts: [],
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      di���q�^
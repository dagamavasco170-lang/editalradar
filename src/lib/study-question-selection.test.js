import { describe, expect, it } from "vitest";
import {
  getNextStudyQuestionIndex,
  resolveStudyQuestion,
} from "./study-question-selection.js";

const questions = [{ id: "q1" }, { id: "q2" }, { id: "q3" }];

describe("seleção estável de questões de estudo", () => {
  it("mantém a questão em correção mesmo quando ela sai da coleção filtrada", () => {
    const pinnedQuestion = questions[0];
    expect(
      resolveStudyQuestion({
        filtered: questions.slice(1),
        index: 0,
        pinnedQuestion,
      }),
    ).toBe(pinnedQuestion);
  });

  it("avança para a primeira questão restante após remover a questão respondida", () => {
    const filtered = questions.slice(1);
    const nextIndex = getNextStudyQuestionIndex({
      filtered,
      currentQuestionId: "q1",
      index: 0,
    });
    expect(filtered[nextIndex]).toEqual(questions[1]);
  });

  it("avança normalmente quando a questão atual permanece na coleção", () => {
    expect(
      getNextStudyQuestionIndex({
        filtered: questions,
        currentQuestionId: "q2",
        index: 1,
      }),
    ).toBe(2);
  });

  it("usa a nova questão filtrada depois que a seleção fixada é limpa", () => {
    const nextFiltered = [questions[2]];
    expect(
      resolveStudyQuestion({
        filtered: nextFiltered,
        index: 0,
        pinnedQuestion: null,
      }),
    ).toBe(questions[2]);
  });

  it("retorna null quando não há questão selecionável", () => {
    expect(resolveStudyQuestion()).toBeNull();
  });
});

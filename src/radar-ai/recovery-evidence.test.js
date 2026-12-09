import { describe, expect, it } from "vitest";
import {
  buildSafeMisconceptionDiagnosis,
  resolveTeacherRecoveryExplanation,
} from "./recovery-evidence.js";

describe("recovery evidence", () => {
  it(
    "accepts only a validated generated explanation for database questions",
    () => {
      expect(
        resolveTeacherRecoveryExplanation({
          question: { databaseId: 42 },
          answerFeedback: {
            generatedExplanation: true,
            explanation: "Conceito validado.",
          },
        }),
      ).toBe("Conceito validado.");
    },
  );

  it("never treats an AI failure message as teaching content", () => {
    expect(
      resolveTeacherRecoveryExplanation({
        question: { databaseId: 42, topic: "Provas anteriores" },
        answerFeedback: {
          generatedExplanation: false,
          explanation:
            "O Professor IA não conseguiu gerar uma explicação segura agora.",
        },
      }),
    ).toBe("");
  });

  it("keeps an authored explanation for local questions", () => {
    expect(
      resolveTeacherRecoveryExplanation({
        question: { explanation: "Regra cadastrada." },
        answerFeedback: { generatedExplanation: false },
      }),
    ).toBe("Regra cadastrada.");
  });

  it("does not turn arbitrary prompt nouns into diagnostic clues", () => {
    const result = buildSafeMisconceptionDiagnosis({
      question: {
        topic: "Democracia",
        prompt:
          "Assinale a alternativa correta sobre cubo, democracia e proposta.",
        options: [["A) alternativa A", "a"]],
      },
      selectedAnswer: "a",
    });
    expect(result.clue).toContain("correta");
    expect(result.clue).not.toContain("cubo");
    expect(result.clue).not.toContain("democracia");
    expect(result.clue).not.toContain("proposta");
  });

  it("uses a neutral clue when the prompt has no command word", () => {
    const result = buildSafeMisconceptionDiagnosis({
      question: {
        topic: "Crase",
        prompt: "A crase ocorre em qual situação?",
        options: [["A) alternativa A", "a"]],
      },
      selectedAnswer: "a",
    });
    expect(result.clue).toContain("regra ou definição");
  });
});

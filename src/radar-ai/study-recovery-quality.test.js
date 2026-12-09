import { describe, expect, it } from "vitest";
import {
  buildMisconceptionDiagnosis,
  buildTeacherRecoveryPlan,
  resolveTeacherRecoveryExplanation,
} from "./study-recovery-quality.js";

describe("study recovery quality", () => {
  it("requires a generated explanation for database-backed questions", () => {
    const question = { databaseId: 42, explanation: "untrusted stale text" };
    expect(
      resolveTeacherRecoveryExplanation({
        question,
        answerFeedback: {
          explanation: "O Professor IA não conseguiu gerar uma explicação segura agora.",
          generatedExplanation: false,
        },
      }),
    ).toBe("");
    expect(
      resolveTeacherRecoveryExplanation({
        question,
        answerFeedback: {
          explanation: "Conceito validado.",
          generatedExplanation: true,
        },
      }),
    ).toBe("Conceito validado.");
  });

  it("allows registered explanations for authored local questions", () => {
    expect(
      resolveTeacherRecoveryExplanation({
        question: { explanation: "Explicação cadastrada.", databaseId: null },
      }),
    ).toBe("Explicação cadastrada.");
  });

  it("keeps clue extraction tied to the command and curated topic", () => {
    const diagnosis = buildMisconceptionDiagnosis({
      question: {
        topic: "Provas anteriores",
        discipline: "Direito",
        prompt:
          "Assinale a alternativa correta sobre cubo, democracia e o que a norma propõe.",
        options: [
          ["A) transparência", "a"],
          ["B) acessibilidade", "b"],
        ],
      },
      selectedAnswer: "b",
    });

    expect(diagnosis.selectedLabel).toBe("B) acessibilidade");
    expect(diagnosis.clue).toBe("correta, direito");
    expect(diagnosis.clue).not.toContain("cubo");
    expect(diagnosis.clue).not.toContain("democracia");
    expect(diagnosis.clue).not.toContain("propõe");
  });

  it(
    "does not claim a specific misconception without supporting evidence",
    () => {
    const plan = buildTeacherRecoveryPlan({
          question: {
            topic: "Provas anteriores",
            prompt: "Questão sobre democracia.",
          },
          selectedAnswer: "A) acessibilidade",
        });

        expect(plan.errorType).toBe("causa não identificada");
        expect(plan.diagnosis).toContain("não permitem determinar");
        expect(plan.history).toContain("histórico ainda insuficiente");
    },
  );

  it("uses valid question explanation as the basis for recovery", () => {
    const plan = buildTeacherRecoveryPlan({
      question: {
        topic: "Acessibilidade",
        prompt: "Assinale a alternativa correta.",
        explanation: "Acessibilidade remove barreiras ao exercício de direitos.",
      },
      selectedAnswer: "A",
    });

    expect(plan.steps[1].detail).toContain("remove barreiras");
    expect(plan.steps[2].detail).toContain("Acessibilidade");
  });

  it("does not turn the service-unavailable notice into lesson content", () => {
    const unavailable =
      "O Professor IA não conseguiu gerar uma explicação segura agora.";
    const plan = buildTeacherRecoveryPlan({
      question: { topic: "Acessibilidade", prompt: "Assinale a correta." },
      selectedAnswer: "A",
      explanation: "",
    });

    expect(plan.steps[1].detail).not.toContain(unavailable);
    expect(plan.steps[1].detail).toContain("consulte uma fonte confiável");
  });
});

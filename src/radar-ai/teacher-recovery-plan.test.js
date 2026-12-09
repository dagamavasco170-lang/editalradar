import { describe, it, expect } from "vitest";
import { buildTeacherRecoveryPlan } from "./teacher-recovery-plan.js";

describe("teacher recovery plan", () => {
  const question = { topic: "Crase", discipline: "Português", prompt: "Assinale a alternativa incorreta.", explanation: "Crase ocorre na fusão de preposição e artigo." };
  it("provides a step-by-step recovery path from a wrong answer", () => {
    const plan = buildTeacherRecoveryPlan({ question, selectedAnswer: "A alternativa A", explanation: question.explanation, diagnosis: { clue: "comando pede incorreta" } });
    expect(plan.errorType).toBe("leitura do comando ou de uma exceção");
    expect(plan.steps).toHaveLength(4);
    expect(plan.steps[1].detail).toContain("Crase");
  });
  it("does not invent a specific error cause without evidence", () => {
    const plan = buildTeacherRecoveryPlan({
      question: { topic: "Provas anteriores", prompt: "Questão sobre democracia." },
      selectedAnswer: "A",
    });
    expect(plan.errorType).toBe("causa não identificada");
    expect(plan.diagnosis).toContain("não permitem determinar");
  });
  it("returns null without a selected answer", () => {
    expect(buildTeacherRecoveryPlan({ question })).toBeNull();
  });
  it("uses history only as context, not as certainty", () => {
    const plan = buildTeacherRecoveryPlan({ question, selectedAnswer: "B", confusionPattern: { attempts: 4, wrong: 2, accuracy: 50 } });
    expect(plan.history).toContain("2 erro(s)");
    expect(plan.confidence).toContain("heurística");
  });
});

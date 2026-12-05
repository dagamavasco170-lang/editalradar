import { describe, expect, it, vi } from "vitest";
import {
  formatStudyQuestionExplanation,
  generateStudyQuestionExplanation,
} from "./generate-study-question-explanation.js";

describe("generateStudyQuestionExplanation", () => {
  it("invokes the server function with a normalized question id", async () => {
    const invoke = vi.fn().mockResolvedValue({
      data: {
        generated: true,
        explanation: {
          summary: "Resumo.",
          concept: "Conceito.",
          reasoning: "Raciocínio.",
          alternatives: [
            { id: "A", explanation: "Incorreta." },
            { id: "B", explanation: "Correta." },
          ],
          takeaway: "Memorize.",
          caveat: "",
        },
      },
      error: null,
    });
    await expect(
      generateStudyQuestionExplanation(
        { functions: { invoke } },
        "42",
        "123e4567-e89b-42d3-a456-426614174000",
      ),
    ).resolves.toMatchObject({ summary: "Resumo." });
    expect(invoke).toHaveBeenCalledWith("study-question-explanation", {
      body: {
        questionId: 42,
        attemptId: "123e4567-e89b-42d3-a456-426614174000",
      },
    });
  });

  it("rejects invalid or incomplete generated responses", async () => {
    await expect(generateStudyQuestionExplanation({}, 42)).rejects.toThrow();
    const invoke = vi
      .fn()
      .mockResolvedValue({ data: { generated: false }, error: null });
    await expect(
      generateStudyQuestionExplanation(
        { functions: { invoke } },
        42,
        "123e4567-e89b-42d3-a456-426614174000",
      ),
    ).rejects.toThrow("passou na validação");
  });

  it("formats the teaching explanation and each alternative without administrative links", () => {
    const formatted = formatStudyQuestionExplanation({
      summary: "A alternativa B aplica a regra.",
      concept: "Conceito central.",
      reasoning: "O enunciado exige essa regra.",
      alternatives: [
        { id: "A", explanation: "Não atende ao comando." },
        { id: "B", explanation: "Atende ao comando." },
      ],
      takeaway: "Identifique o comando.",
      caveat: "Confira a legislação vigente.",
    });
    expect(formatted).toContain("Análise das alternativas");
    expect(formatted).toContain("B) Atende ao comando.");
    expect(formatted).toContain("Atenção");
  });
});

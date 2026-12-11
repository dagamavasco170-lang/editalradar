import { describe, expect, it } from "vitest";
import {
  buildOfficialQuestionContext,
  isEligibleOfficialQuestion,
} from "./official-question-context.js";

const verifiedQuestion = {
  id: "question-1",
  origin: "exam_import",
  questionVerified: true,
  provenanceVerified: true,
  rightsReviewed: true,
  sourceUrl: "https://cdn.cebraspe.org.br/provas/caderno.pdf",
  sourceDocumentHash: "a".repeat(64),
  sourcePage: 3,
  sourceQuestionNumber: 12,
  discipline: "Direito Administrativo",
  topic: "Atos administrativos",
  prompt: "  Assinale a alternativa correta, conforme o texto oficial.  ",
  options: [" A) primeira alternativa ", "B) segunda alternativa"],
  answer: "A",
  explanation: "Justificativa literal preservada.",
};

describe("official question context", () => {
  it("accepts credential-free HTTPS provenance and rejects unsafe or malformed URLs", () => {
    expect(isEligibleOfficialQuestion(verifiedQuestion)).toBe(true);

    for (const sourceUrl of [
      "http://cdn.cebraspe.org.br/provas/caderno.pdf",
      "javascript:alert(1)",
      "https://user:password@cdn.cebraspe.org.br/provas/caderno.pdf",
      "https://",
      "not a URL",
      "",
      null,
    ]) {
      expect(
        isEligibleOfficialQuestion({ ...verifiedQuestion, sourceUrl }),
      ).toBe(false);
    }
  });

  it("preserves the official statement and alternatives literally in the evidence context", () => {
    const result = buildOfficialQuestionContext([verifiedQuestion]);

    expect(result.totalSelected).toBe(1);
    expect(result.items[0].statement).toBe(verifiedQuestion.prompt);
    expect(result.items[0].options).toEqual(verifiedQuestion.options);
    expect(result.items[0].provenance.sourceUrl).toBe(
      verifiedQuestion.sourceUrl,
    );
    expect(result.rejected).toEqual([]);
  });

  it("rejects records with incomplete verification even when their URL is valid", () => {
    const result = buildOfficialQuestionContext([
      { ...verifiedQuestion, provenanceVerified: false },
    ]);

    expect(result.items).toEqual([]);
    expect(result.rejected).toEqual([
      {
        id: "question-1",
        reason: "official-question-verification-or-provenance-incomplete",
      },
    ]);
  });
});

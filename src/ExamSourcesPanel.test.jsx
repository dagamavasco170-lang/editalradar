import { describe, expect, it } from "vitest";
import { getExamSourceLinks } from "./ExamSourcesPanel.jsx";

describe("getExamSourceLinks", () => {
  it("uses a verified official source when the direct exam URL is unavailable", () => {
    expect(
      getExamSourceLinks({
        exam_url: "javascript:alert(1)",
        source_url: "https://www.gov.br/concursos",
        answer_key_url: "https://www.cebraspe.org.br/gabarito.pdf",
      }),
    ).toEqual({
      examUrl: "https://www.gov.br/concursos",
      answerKeyUrl: "https://www.cebraspe.org.br/gabarito.pdf",
      sourceUrl: "https://www.gov.br/concursos",
      hasDirectExamUrl: false,
    });
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,unsafe",
    "http://www.gov.br/concursos",
    "https://www.gov.br.evil.example/concursos",
    "https://user:pass@www.gov.br/concursos",
    "",
    null,
    undefined,
  ])("does not expose an unverified source URL as a link: %s", (sourceUrl) => {
    const links = getExamSourceLinks({
      exam_url: "https://attacker.example/exam.pdf",
      source_url: sourceUrl,
      answer_key_url: sourceUrl,
    });

    expect(links.examUrl).toBeNull();
    expect(links.answerKeyUrl).toBeNull();
    expect(links.sourceUrl).toBeNull();
    expect(links.hasDirectExamUrl).toBe(false);
  });

  it("prefers a verified direct exam URL over the source landing page", () => {
    expect(
      getExamSourceLinks({
        exam_url: "https://cdn.cebraspe.org.br/provas/exam.pdf",
        source_url: "https://www.gov.br/concursos",
        answer_key_url: "https://not-an-official-source.example/key.pdf",
      }),
    ).toEqual({
      examUrl: "https://cdn.cebraspe.org.br/provas/exam.pdf",
      answerKeyUrl: null,
      sourceUrl: "https://www.gov.br/concursos",
      hasDirectExamUrl: true,
    });
  });
});

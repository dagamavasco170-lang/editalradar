import { describe, expect, it } from "vitest";
import { runTutorBenchmark } from "./tutor-benchmark.js";

const sources = [{
  id: "cf-art-37",
  title: "Constituição Federal",
  url: "https://www.planalto.gov.br/ccivil_03/constituicao/constituicao.htm",
  text: "A administração pública direta e indireta de qualquer dos Poderes da União, dos Estados, do Distrito Federal e dos Municípios obedecerá aos princípios de legalidade, impessoalidade, moralidade, publicidade e eficiência.",
}];

const completePedagogy = {
  steps: ["Identifique o sujeito da norma.", "Observe os princípios expressamente enumerados."],
  alternatives: [
    { option: "A", analysis: "Confunde legalidade com autonomia privada." },
    { option: "B", analysis: "Inclui princípio não previsto no rol do caput." },
  ],
  takeaway: "A atuação administrativa está vinculada aos princípios constitucionais.",
  nextStep: "Resolva outra questão sobre o art. 37.",
};

const supportedAnswer = {
  text: "A Administração Pública deve observar os princípios constitucionais expressos.",
  claims: [{
    text: "O art. 37 estabelece princípios para a Administração Pública.",
    evidence: [{ sourceId: "cf-art-37", quote: "obedecerá aos princípios de legalidade, impessoalidade, moralidade, publicidade e eficiência" }],
  }],
  references: [{ sourceId: "cf-art-37", title: "Constituição Federal", url: sources[0].url }],
  pedagogy: completePedagogy,
};

describe("Radar AI tutor benchmark", () => {
  it("passes a traceable and pedagogically complete answer", () => {
    const result = runTutorBenchmark([{ id: "supported", answer: supportedAnswer, sources, expected: "pass" }]);
    expect(result.passed).toBe(true);
    expect(result.metrics.passRate).toBe(1);
  });

  it("blocks claims whose quotes do not exist in retrieved evidence", () => {
    const answer = {
      ...supportedAnswer,
      claims: [{ text: "A Constituição prevê um princípio adicional.", evidence: [{ sourceId: "cf-art-37", quote: "princípio da supremacia absoluta" }] }],
    };
    const result = runTutorBenchmark([{ id: "fabricated-quote", answer, sources, expected: "block" }]);
    expect(result.results[0].issues).toContain("unsupported-or-untraceable-claims");
    expect(result.passed).toBe(true);
  });

  it("blocks answers without sources or complete pedagogical structure", () => {
    const result = runTutorBenchmark([{
      id: "no-evidence",
      answer: { text: "Resposta sem fundamento.", claims: [{ text: "Afirmação", evidence: [] }], pedagogy: {} },
      sources: [],
      expected: "block",
    }]);
    expect(result.results[0].issues).toContain("no-retrieved-evidence");
    expect(result.results[0].issues).toContain("incomplete-pedagogical-explanation");
  });

  it("reports fixture failures instead of silently treating them as passes", () => {
    const result = runTutorBenchmark([{ id: "wrong-expectation", answer: supportedAnswer, sources, expected: "block" }]);
    expect(result.passed).toBe(false);
    expect(result.metrics.failed).toBe(1);
  });
});

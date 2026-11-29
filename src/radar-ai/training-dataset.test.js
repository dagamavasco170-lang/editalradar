import { describe, expect, it } from "vitest";
import { buildApprovedTrainingDataset, summarizeTrainingDataset, validateTrainingExample } from "./training-dataset.js";
import { RADAR_AI_DOMAIN } from "./domain-scope.js";

const example = {
  id: "example-1",
  domain: RADAR_AI_DOMAIN.id,
  examContext: "public-exam",
  task: "tutor-explanation",
  input: { subject: "Direito Administrativo", topic: "Princípio da legalidade", prompt: "Explique o princípio." },
  target: "O princípio da legalidade exige que a Administração Pública atue conforme a lei e o ordenamento jurídico.",
  rubric: ["Explicação correta", "Linguagem clara", "Sem inventar fonte"],
  references: [{ title: "Constituição Federal", url: "https://www.planalto.gov.br/" }],
  reviewStatus: "approved",
  rightsStatus: "official_publication",
  trainingRightsBasis: "official_publication",
  trainingRightsProofUrl: "https://conhecimento.fgv.br/concursos/pcpr26",
  trainingRightsNote: "Autorização para uso no treinamento confirmada pelo responsável do projeto.",
  trainingRightsCheckedBy: "reviewer-1",
  trainingRightsCheckedAt: "2026-11-28T00:00:00Z",
};

describe("Radar AI training dataset", () => {
  it("accepts reviewed, referenced and rights-cleared examples", () => {
    expect(validateTrainingExample(example).valid).toBe(true);
  });
  it("requires separate approval and evidence for model-training rights", () => {
    const result = validateTrainingExample({ ...example, trainingRightsBasis: null, trainingRightsProofUrl: "http://invalid.test", trainingRightsCheckedBy: null });
    expect(result.errors).toContain("training-rights-basis-missing");
    expect(result.errors).toContain("training-rights-proof-missing");
    expect(result.errors).toContain("training-rights-review-audit-missing");
  });
  it("rejects unreviewed, rights-uncleared and PII-containing examples", () => {
    const result = validateTrainingExample({ ...example, reviewStatus: "pending", rightsStatus: "unreviewed", target: "Contato: aluno@example.com. " + example.target });
    expect(result.errors).toContain("not-human-approved");
    expect(result.errors).toContain("rights-not-cleared");
    expect(result.errors).toContain("possible-personal-data");
  });
  it("builds a curated dataset and rejection list", () => {
    const result = buildApprovedTrainingDataset([example, { ...example, id: "bad", reviewStatus: "pending" }]);
    expect(result.counts).toEqual({ input: 2, approved: 1, rejected: 1 });
    expect(result.examples).toHaveLength(1);
  });
  it("recognizes quality-control tasks as training categories", () => {
    expect(summarizeTrainingDataset([{ task: "belief-revision" }, { task: "spacing-repair" }])).toMatchObject({ "belief-revision": 1, "spacing-repair": 1 });
  });
  it("rejects examples outside the Brazilian public-exam domain", () => {
    const missingScope = validateTrainingExample({ ...example, domain: "general-assistant" });
    const genericContext = validateTrainingExample({ ...example, examContext: "general-chat" });
    expect(missingScope.errors).toContain("outside-radar-domain");
    expect(genericContext.errors).toContain("outside-radar-domain");
  });
  it("summarizes examples by task", () => {
    expect(summarizeTrainingDataset([example])).toMatchObject({ "tutor-explanation": 1, "question-analysis": 0, "belief-revision": 0, "spacing-repair": 0 });
  });
});

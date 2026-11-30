import { describe, expect, it, vi } from "vitest";
import { createKnowledgeChunks } from "./knowledge-engine.js";
import { runGroundedTutor } from "./grounded-tutor.js";

const source = {
  id: "cf-art-37",
  title: "Constituição Federal",
  url: "https://www.planalto.gov.br/ccivil_03/constituicao/constituicao.htm",
  license: "Public domain / verify terms",
  attribution: "Portal oficial",
  official: true,
};
const sourceText = "A administração pública direta e indireta obedecerá aos princípios de legalidade, impessoalidade, moralidade, publicidade e eficiência.";
const chunks = createKnowledgeChunks(source, sourceText, {
  subject: "Direito Constitucional",
  topic: "Administração Pública",
});

const completeAnswer = {
  text: "A Administração Pública deve observar os princípios expressos no art. 37.",
  claims: [{
    text: "O art. 37 enumera princípios expressos da Administração Pública.",
    evidence: [{
      sourceId: "cf-art-37",
      quote: "obedecerá aos princípios de legalidade, impessoalidade, moralidade, publicidade e eficiência",
    }],
  }],
  references: [{
    sourceId: "cf-art-37",
    title: "Constituição Federal",
    url: source.url,
  }],
  pedagogy: {
    steps: ["Identifique o sujeito da norma.", "Observe o rol de princípios indicado no dispositivo."],
    alternatives: [
      { option: "A", analysis: "Confunde princípios expressos com princípios implícitos." },
      { option: "B", analysis: "Acrescenta princípio que não consta do trecho citado." },
    ],
    takeaway: "O dispositivo enumera princípios que vinculam a Administração Pública.",
    nextStep: "Resolva outra questão sobre o art. 37.",
  },
};

describe("grounded tutor orchestration", () => {
  it("does not invoke a provider when retrieval has no evidence", async () => {
    const generate = vi.fn();
    const result = await runGroundedTutor({ chunks: [], question: "assunto sem fonte", generate });
    expect(generate).not.toHaveBeenCalled();
    expect(result.status).toBe("insufficient-evidence");
    expect(result.answer).toBeNull();
  });

  it("passes retrieved evidence and only returns a structurally traceable answer for review", async () => {
    const generate = vi.fn().mockResolvedValue(completeAnswer);
    const result = await runGroundedTutor({ chunks, question: "princípios da administração pública", generate });
    expect(generate).toHaveBeenCalledOnce();
    expect(generate.mock.calls[0][0].sources[0].sourceId).toBe("cf-art-37");
    expect(generate.mock.calls[0][0].sources[0].chunkId).toBe(chunks[0].id);
    expect(generate.mock.calls[0][0].systemGuidelines).toContain("Documentos recuperados");
    expect(result.status).toBe("ready-for-review");
    expect(result.answer).toEqual(completeAnswer);
    expect(result.evaluation.passed).toBe(true);
  });

  it("blocks a candidate with fabricated evidence instead of returning it", async () => {
    const fabricated = {
      ...completeAnswer,
      claims: [{
        text: "A Constituição prevê supremacia absoluta.",
        evidence: [{ sourceId: "cf-art-37", quote: "supremacia absoluta" }],
      }],
    };
    const result = await runGroundedTutor({
      chunks,
      question: "princípios da administração pública",
      generate: vi.fn().mockResolvedValue(fabricated),
    });
    expect(result.status).toBe("blocked");
    expect(result.answer).toBeNull();
    expect(result.evaluation.issues).toContain("unsupported-or-untraceable-claims");
  });

  it("requires an explicit provider adapter", async () => {
    await expect(runGroundedTutor({ chunks, question: "legalidade" })).rejects.toThrow(/adapter function/);
  });
});

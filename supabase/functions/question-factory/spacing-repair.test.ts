import { describe, expect, it } from "vitest";
import {
  MAX_SPACING_REPAIR_CANDIDATES,
  repairSpacingCandidates,
  validateSpacingRepairRequest
} from "./spacing-repair.ts";

const lexicon = new Set([
  "ácido", "fosfórico", "pode", "ser", "obtido", "principalmente", "por", "meio",
  "dois", "processos", "industriais", "primeira", "segunda", "terceira", "quarta",
  "alternativa", "conteúdo", "suficientemente", "extenso", "validação", "questão",
  "o", "a", "de", "e", "na", "reação", "da", "rocha", "fática", "forma",
  "sulfato", "cálcio", "se", "sem", "muito", "permaneceu", "durante", "dias",
  "sob", "guarda", "policiais", "local", "ermo", "homem", "apresenta", "nervoso",
  "com", "olheiras", "acentuadas", "roupas", "forte", "odor", "urina", "mas",
  "não", "são", "observadas", "lesões", "corporais", "visíveis"
]);

const candidates = [{
  page: 14,
  questionNumber: 17,
  prompt: "Oácidofosfórico(H3PO4)podeserobtido principalmente pormeio de dois processos industriais.",
  options: [
    { id: "a", text: "Primeiraalternativa com texto suficientemente extenso para a validação." },
    { id: "b", text: "Segunda alternativa com texto suficientemente extenso para a validação." },
    { id: "c", text: "Terceira alternativa com texto suficientemente extenso para a validação." },
    { id: "d", text: "Quarta alternativa com texto suficientemente extenso para a validação." }
  ]
}];

describe("Radar AI próprio — correção de espaçamento", () => {
  it("accepts a bounded, structurally valid candidate batch", () => {
    const result = validateSpacingRepairRequest(candidates);
    expect(result.valid).toBe(true);
    expect(result.questions).toEqual(candidates);
  });

  it("caps candidate count and payload size", () => {
    expect(validateSpacingRepairRequest(Array.from(
      { length: MAX_SPACING_REPAIR_CANDIDATES + 1 }, () => candidates[0]
    )).valid).toBe(false);
    expect(validateSpacingRepairRequest([{
      ...candidates[0],
      options: candidates[0].options.map((option) => ({ ...option, text: option.text.repeat(100) }))
    }]).valid).toBe(false);
  });

  it("restores Portuguese word boundaries without changing formulas, identifiers or content", () => {
    const result = repairSpacingCandidates(candidates, lexicon);
    expect(result.repairedCount).toBe(1);
    expect(result.repairs[0].safeToRepair).toBe(true);
    expect(result.repairs[0].prompt).toContain("O ácido fosfórico");
    expect(result.repairs[0].prompt).toContain("(H3PO4)");
    expect(result.repairs[0].prompt).toContain("pode ser obtido");
    expect(result.repairs[0].options.map((option) => option.id)).toEqual(["a", "b", "c", "d"]);
    expect(result.repairs[0].options[0].text).toContain("Primeira alternativa");
    expect(result.repairs[0].prompt.replace(/\s+/gu, "")).toBe(candidates[0].prompt.replace(/\s+/gu, ""));
  });

  it("repairs spacing after punctuation, preserving punctuation and numbers", () => {
    const input = [{
      page: 5, questionNumber: 3,
      prompt: "Durante a prova,permaneceu por 2 dias. A banca confirmou o resultado.",
      options: [
        { id: "a", text: "Primeira alternativa suficientemente longa para o teste." },
        { id: "b", text: "Segunda alternativa suficientemente longa para o teste." }
      ]
    }];
    const result = repairSpacingCandidates(input, lexicon);
    expect(result.repairs[0].safeToRepair).toBe(true);
    expect(result.repairs[0].prompt).toBe("Durante a prova, permaneceu por 2 dias. A banca confirmou o resultado.");
  });

  it("does not split legitimate long words or technical formulas", () => {
    const input = [{
      page: 6, questionNumber: 4,
      prompt: "A retrocompatibilidade e o composto H3PO4 devem permanecer integralmente preservados no texto.",
      options: [
        { id: "a", text: "A primeira alternativa contém conteúdo suficiente e preservado." },
        { id: "b", text: "A segunda alternativa contém conteúdo suficiente e preservado." }
      ]
    }];
    const result = repairSpacingCandidates(input, new Set([...lexicon, "retrocompatibilidade", "composto", "devem", "permanecer", "integralmente", "preservados", "texto", "contém", "primeira", "segunda", "suficiente", "preservado"]));
    expect(result.repairs[0].prompt).toBe(input[0].prompt);
    expect(result.repairs[0].safeToRepair).toBe(false);
  });

  it("does not guess when a suspicious long token is not uniquely segmentable", () => {
    const input = [{
      page: 2, questionNumber: 8,
      prompt: "Durante a prova, administração pública deve ser analisada cuidadosamente.",
      options: [
        { id: "a", text: "Primeira alternativa suficientemente longa para o teste." },
        { id: "b", text: "Segunda alternativa suficientemente longa para o teste." }
      ]
    }];
    const result = repairSpacingCandidates(input, new Set(["durante", "prova", "administração", "pública", "deve", "ser", "analisada", "cuidadosamente", "primeira", "segunda", "alternativa", "suficientemente", "longa", "teste", "a", "o"]));
    expect(result.repairs[0].safeToRepair).toBe(false);
    expect(result.repairs[0].prompt).toBe(input[0].prompt);
  });
});

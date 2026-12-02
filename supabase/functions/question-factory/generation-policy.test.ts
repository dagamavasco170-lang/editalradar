import { describe, expect, it } from "vitest";
import {
  GENERAL_WEB_QUESTION_GENERATION_ENABLED,
  isQuestionFactoryModeAllowed
} from "./generation-policy.ts";

describe("Política de fidelidade a PDFs oficiais", () => {
  it("mantém desativada a geração genérica baseada em fontes web", () => {
    expect(GENERAL_WEB_QUESTION_GENERATION_ENABLED).toBe(false);
  });

  it("bloqueia as chamadas agendadas e manuais de geração genérica", () => {
    expect(isQuestionFactoryModeAllowed("scheduled")).toBe(false);
    expect(isQuestionFactoryModeAllowed("generate")).toBe(false);
  });

  it("mantém disponível somente o fluxo separado de sugestões de espaçamento", () => {
    expect(isQuestionFactoryModeAllowed("repair_spacing")).toBe(true);
  });
});

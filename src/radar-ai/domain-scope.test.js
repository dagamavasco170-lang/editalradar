import { describe, expect, it } from "vitest";
import {
  isRadarAiDomainExample,
  isSupportedExamContext,
  RADAR_AI_DOMAIN,
  RADAR_AI_EXAM_CONTEXTS,
} from "./domain-scope.js";

describe("Radar AI domain scope", () => {
  it("defines one narrow initial domain: Brazilian public examinations", () => {
    expect(RADAR_AI_DOMAIN).toMatchObject({
      id: "public-exams-br",
      language: "pt-BR",
      jurisdiction: "BR",
    });
  });

  it("allows only exam-related contexts", () => {
    for (const context of RADAR_AI_EXAM_CONTEXTS) {
      expect(isSupportedExamContext(context)).toBe(true);
    }
    expect(isSupportedExamContext("general-chat")).toBe(false);
    expect(isSupportedExamContext("general-programming")).toBe(false);
  });

  it("requires both the fixed domain and an explicit exam context", () => {
    expect(isRadarAiDomainExample({
      domain: RADAR_AI_DOMAIN.id,
      examContext: "exam-question",
    })).toBe(true);
    expect(isRadarAiDomainExample({
      domain: "general-assistant",
      examContext: "exam-question",
    })).toBe(false);
    expect(isRadarAiDomainExample({
      domain: RADAR_AI_DOMAIN.id,
      examContext: "general-chat",
    })).toBe(false);
    expect(isRadarAiDomainExample({
      domain: RADAR_AI_DOMAIN.id,
    })).toBe(false);
  });
});

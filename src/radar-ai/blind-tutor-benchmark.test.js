import { describe, expect, it } from "vitest";
import { buildBlindTutorRequest, createBlindTutorRecord } from "./blind-tutor-benchmark.js";

const testCase = {
  id: "case-001",
  question: {
    prompt: "Enunciado oficial preservado integralmente para teste cego.",
    options: [{ id: "A", text: "Alternativa A integral." }, { id: "B", text: "Alternativa B integral." }],
  },
  goldAnswerKey: { answer: "B", sourceUrl: "https://example.org/key.pdf" },
  tutorResponse: { text: "Resposta antiga que não pode ser reutilizada." },
};
const validResponse = {
  text: "Análise independente da questão.",
  proposedAnswer: "A",
  alternatives: [
    { option: "A", analysis: "A alternativa A é compatível." },
    { option: "B", analysis: "A alternativa B não se aplica." },
  ],
  uncertainty: "",
};

describe("blind tutor benchmark generation", () => {
  it("sends only the statement and alternatives, never the gold answer or existing response", () => {
    const request = buildBlindTutorRequest(testCase);
    const serialized = JSON.stringify(request);
    expect(serialized).toContain(testCase.question.prompt);
    expect(serialized).toContain("Alternativa A integral.");
    expect(serialized).not.toContain('"goldAnswerKey"');
    expect(serialized).not.toContain('"answer":"B"');
    expect(serialized).not.toContain("Resposta antiga");
    expect(serialized).not.toContain("key.pdf");
  });

  it("records a reproducible response and question hash without attaching the answer key", () => {
    const record = createBlindTutorRecord(testCase, validResponse, { generatedAt: "2026-12-02T12:00:00.000Z" });
    expect(record.responseSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(record.questionSnapshotSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(record.generationMode).toBe("blind-question-only");
    expect(JSON.stringify(record)).not.toContain("goldAnswerKey");
  });

  it("rejects incomplete questions, duplicate option ids and invalid timestamps", () => {
    expect(() => buildBlindTutorRequest({ question: { prompt: "curto", options: [] } })).toThrow();
    expect(() => buildBlindTutorRequest({ question: { prompt: testCase.question.prompt, options: [testCase.question.options[0], testCase.question.options[0]] } })).toThrow(/duplicados/);
    expect(() => createBlindTutorRecord(testCase, validResponse, { generatedAt: "invalid" })).toThrow(/Timestamp/);
  });

  it("rejects malformed model response fields instead of storing unscorable output", () => {
    expect(() => createBlindTutorRecord(testCase, { ...validResponse, proposedAnswer: "Z" })).toThrow(/proposedAnswer/);
    expect(() => createBlindTutorRecord(testCase, { ...validResponse, alternatives: [{ option: "A", analysis: "ok" }] })).toThrow(/cada alternativa/);
    expect(() => createBlindTutorRecord(testCase, { ...validResponse, alternatives: [validResponse.alternatives[0], validResponse.alternatives[0]] })).toThrow(/cada alternativa/);
    expect(() => createBlindTutorRecord(testCase, { ...validResponse, uncertainty: null })).toThrow(/uncertainty/);
    expect(() => createBlindTutorRecord(testCase, { text: " " })).toThrow();
  });
});

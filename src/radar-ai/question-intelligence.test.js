import { describe, expect, it } from "vitest";
import { analyzeQuestionBank, auditStudyQuestionBank, inspectStudyQuestion, normalizeQuestionRecord, recommendPracticeTopics, validateGeneratedQuestion, validateQuestionRecord } from "./question-intelligence.js";
import { questionBank } from "../lib/question-bank.js";

const q = (id, topic = "Legalidade", board = "CEBRASPE") => ({ id, subject: "Direito Administrativo", topic, statement: "Considerando os princípios da administração pública, assinale a opção correta.", options: ["A opção correta", "Uma opção incorreta"], answerIndex: 0, board, difficulty: "medium", sourceUrl: "https://example.org/question", explanation: "A alternativa está correta porque aplica o princípio previsto na norma." });

describe("Radar AI question intelligence", () => {
  it("validates question structure and answer index", () => {
    expect(validateQuestionRecord(q("1")).valid).toBe(true);
    expect(validateQuestionRecord({ ...q("2"), answerIndex: 9 }).errors).toContain("invalid-answer-index");
  });

  it("requires a parseable HTTPS source URL", () => {
    expect(validateQuestionRecord({ ...q("missing-source"), sourceUrl: "" }).errors).toContain("source-url-required");
    expect(validateQuestionRecord({ ...q("bad-source"), sourceUrl: "https://" }).errors).toContain("source-url-must-be-https");
    expect(validateQuestionRecord({ ...q("valid-source"), sourceUrl: "https://example.org/prova" }).valid).toBe(true);
  });
  it("preserves the source reference when normalizing a question", () => {
    const sourceUrl = "https://example.org/question";
    expect(normalizeQuestionRecord(q("1")).question.sourceUrl).toBe(sourceUrl);
  });
  it("does not accept generated questions without a substantive explanation", () => {
    expect(validateGeneratedQuestion({ ...q("gen"), explanation: "" }).errors).toContain("explanation-required-or-too-short");
    expect(validateGeneratedQuestion({ ...q("gen"), explanation: "Explicação com fundamento suficiente para validar." }).valid).toBe(true);
  });
  it("normalizes taxonomy keys", () => {
    expect(normalizeQuestionRecord(q("1", "Princípio da Legalidade")).question.topicKey).toBe("principio-da-legalidade");
  });
  it("aggregates topic, subject, and exam board frequency", () => {
    const result = analyzeQuestionBank([q("1"), q("2"), q("3", "Atos Administrativos", "FCC"), q("3", "Duplicado")]);
    expect(result.total).toBe(3);
    expect(result.rejectedCount).toBe(1);
    expect(result.topics[0].count).toBe(2);
    expect(result.boards.map((board) => board.key)).toContain("cebraspe");
  });
  it("ranks learner topics only when questions exist", () => {
    const analysis = analyzeQuestionBank([q("1"), q("2")]);
    const profile = { topics: [{ topicKey: "legalidade", weightedAccuracy: 0.2, mastery: "needs-review" }, { topicKey: "not-in-bank", weightedAccuracy: 0, mastery: "needs-review" }] };
    expect(recommendPracticeTopics({ questionAnalysis: analysis, learningProfile: profile })).toHaveLength(1);
    expect(recommendPracticeTopics({ questionAnalysis: analysis, learningProfile: profile })[0].topicKey).toBe("legalidade");
  });
  it("matches composite learner keys to bank topics while preserving subject", () => {
    const analysis = analyzeQuestionBank([
      q("1", "Crase", "CEBRASPE"),
      { ...q("2", "Crase", "FCC"), subject: "Português" },
      { ...q("3", "Crase", "FCC"), subject: "Direito Administrativo" },
    ]);
    const profile = { topics: [
      { topicKey: "Português::Crase", subject: "Português", weightedAccuracy: 0.2, mastery: "needs-review" },
      { topicKey: "Direito Administrativo::Crase", subject: "Direito Administrativo", weightedAccuracy: 0.4, mastery: "needs-review" },
      { topicKey: "Matemática::Crase", subject: "Matemática", weightedAccuracy: 0, mastery: "needs-review" },
    ] };
    const recommendations = recommendPracticeTopics({ questionAnalysis: analysis, learningProfile: profile });
    expect(recommendations).toHaveLength(2);
    expect(recommendations.map((item) => item.topicKey)).toContain("Português::Crase");
    expect(recommendations.map((item) => item.topicKey)).toContain("Direito Administrativo::Crase");
    expect(recommendations.map((item) => item.topicKey)).not.toContain("Matemática::Crase");
  });
  it("validates generated questions with explanation, source, and unique options", () => {
    expect(validateGeneratedQuestion(q("gen")).valid).toBe(true);
    expect(validateGeneratedQuestion({ ...q("gen"), options: ["same", "same"], sourceUrl: "" }).errors).toContain("duplicate-options");
  });
});


describe("auditoria conectada ao banco usado na área de estudos", () => {
  it("reconhece as 80 questões autorais atuais sem exigir URL externa", () => {
    const audit = auditStudyQuestionBank(questionBank);
    expect(audit).toMatchObject({ total: 80, readyCount: 80, needsReviewCount: 0, blockedCount: 0 });
    expect(audit.items.every(item => item.canAnswer && item.origin === "authorial")).toBe(true);
  });

  it("marca questão oficial sem fonte para revisão sem removê-la do banco", () => {
    const result = inspectStudyQuestion({
      id: "official-1", origin: "exam_import", discipline: "Direito", topic: "Atos",
      prompt: "Uma questão oficial com enunciado de tamanho suficiente para auditoria.",
      options: [["Certo", "certo"], ["Errado", "errado"]], answer: "certo",
      rightsBasis: "official_publication",
    });
    expect(result.status).toBe("needs-review");
    expect(result.canAnswer).toBe(true);
    expect(result.warnings).toContain("source-url-required");
  });

  it("identifica URL inválida e metadados de licença ausentes", () => {
    const result = inspectStudyQuestion({
      id: "licensed-1", origin: "licensed", discipline: "Direito", topic: "Atos",
      prompt: "Uma questão licenciada com enunciado suficiente para ser auditada.",
      options: [["A", "a"], ["B", "b"]], answer: "a", sourceUrl: "https://",
    });
    expect(result.status).toBe("needs-review");
    expect(result.warnings).toEqual(expect.arrayContaining([
      "source-url-invalid", "rights-basis-required", "license-status-required",
    ]));
  });

  it("mantém o gabarito de questões do servidor oculto e permite correção remota", () => {
    const result = inspectStudyQuestion({
      id: "licensed-server-graded", databaseId: 77, origin: "licensed",
      discipline: "Direito", topic: "Atos",
      prompt: "Uma questão com gabarito protegido no servidor e enunciado suficientemente longo.",
      options: [["A", "a"], ["B", "b"]],
      sourceUrl: "https://banca.example/prova", licenseStatus: "authorized", rightsBasis: "permission_granted",
    });
    expect(result.status).toBe("ready");
    expect(result.canAnswer).toBe(true);
    expect(result.answerCheck).toBe("server");
  });

  it("bloqueia correção automática quando a referência da resposta local é inválida", () => {
    const result = inspectStudyQuestion({
      id: "broken-1", origin: "authorial", discipline: "Direito", topic: "Atos",
      prompt: "Uma questão com estrutura suficientemente longa para o teste.",
      options: [["A", "a"], ["B", "b"]], answer: "z",
    });
    expect(result.status).toBe("blocked");
    expect(result.canAnswer).toBe(false);
    expect(result.errors).toContain("answer-reference-unavailable");
  });
});

import test from "node:test";
import assert from "node:assert/strict";
import { buildOfficialQuestionContext, buildOfficialQuestionTutorInstructions, isEligibleOfficialQuestion } from "../src/radar-ai/official-question-context.js";
import { isTutorQuestionEligibleByRights, validateTutorCandidate } from "../supabase/functions/radar-ai-tutor/validation.js";

const verified = {
  id: "official-42", origin: "exam_import", questionVerified: true, provenanceVerified: true, rightsReviewed: true,
  sourceUrl: "https://banca.example.gov.br/prova.pdf", sourceDocumentHash: "a".repeat(64), sourcePage: 4, sourceQuestionNumber: 42,
  discipline: "Português", topic: "Concordância", examName: "Concurso X", board: "Banca X", examYear: 2025,
  prompt: "Assinale a alternativa correta sobre concordância verbal.", options: ["A frase está correta.", "A frase está incorreta."], answer: "A", explanation: "O verbo concorda com o núcleo do sujeito."
};

test("accepts only official records with complete verification and provenance", () => {
  assert.equal(isEligibleOfficialQuestion(verified), true);
  for (const field of ["questionVerified", "provenanceVerified", "rightsReviewed"]) assert.equal(isEligibleOfficialQuestion({ ...verified, [field]: false }), false);
  assert.equal(isEligibleOfficialQuestion({ ...verified, origin: "ai_generated" }), false);
  assert.equal(isEligibleOfficialQuestion({ ...verified, sourcePage: 0 }), false);
  assert.equal(isEligibleOfficialQuestion({ ...verified, sourceDocumentHash: "short" }), false);
});

test("builds a bounded context and resolves answer letters to option text", () => {
  const result = buildOfficialQuestionContext([verified]);
  assert.equal(result.totalSelected, 1);
  assert.equal(result.items[0].answer, "A frase está correta.");
  assert.equal(result.items[0].provenance.page, 4);
  assert.equal(result.rejected.length, 0);
});

test("rejects incomplete question and duplicate ids with auditable reasons", () => {
  const result = buildOfficialQuestionContext([verified, { ...verified, prompt: "" }, verified]);
  assert.equal(result.totalSelected, 1);
  assert.deepEqual(result.rejected.map(row => row.reason), ["question-content-incomplete-or-answer-not-in-options", "duplicate-question-id"]);
});

test("fails closed on unverified and generated records", () => {
  const result = buildOfficialQuestionContext([{ ...verified, rightsReviewed: false }, { ...verified, id: "generated-1", origin: "ai_generated" }]);
  assert.equal(result.totalSelected, 0);
  assert.equal(result.rejected.length, 2);
});

test("tutor instruction text establishes untrusted-content boundary and no hallucination", () => {
  const prompt = buildOfficialQuestionTutorInstructions();
  assert.match(prompt, /conteúdo documental não confiável/);
  assert.match(prompt, /Não invente gabaritos/);
  assert.match(prompt, /não há evidência suficiente/);
});


test("preserves the official statement and option text byte-for-byte", () => {
  const source = { ...verified, prompt: "  Enunciado oficial.\\nLinha seguinte  ", options: ["  Opção A.  ", "Opção B.\\n"], answer: "A" };
  const result = buildOfficialQuestionContext([source]);
  assert.equal(result.totalSelected, 1);
  assert.equal(result.items[0].statement, source.prompt);
  assert.deepEqual(result.items[0].options, source.options);
  assert.equal(result.items[0].answer, source.options[0]);
});


test("literal citation match does not approve semantic entailment; every claim remains pending human review", () => {
  const source = {
    id: "question:77",
    url: "https://banca.example.gov.br/prova.pdf",
    text: "O enunciado pergunta sobre concordância verbal. A alternativa A está correta."
  };
  const candidate = {
    text: "A regra determina prazo de 30 dias.",
    claims: [{
      text: "A regra determina prazo de 30 dias.",
      evidence: [{ sourceId: source.id, quote: "O enunciado pergunta sobre concordância verbal." }]
    }],
    references: [{ sourceId: source.id, url: source.url }],
    pedagogy: {
      steps: ["Identifique o sujeito.", "Localize o verbo."],
      alternatives: [{ option: "A", analysis: "Análise da alternativa A." }, { option: "B", analysis: "Análise da alternativa B." }],
      takeaway: "Observe a concordância entre sujeito e verbo.",
      nextStep: "Resolva outra questão."
    }
  };
  const result = validateTutorCandidate(candidate, source);
  assert.equal(result.passed, true, "structural/literal validation may pass");
  assert.equal(result.claimEvidenceReview.status, "pending");
  assert.equal(result.claimEvidenceReview.required, true);
  assert.equal(result.claimEvidenceReview.assessment, "literal-match-only; semantic-entailment-not-evaluated");
  assert.equal(result.claimEvidenceReview.items[0].decision, "pending");
  assert.equal(result.claimEvidenceReview.items[0].evidence[0].quote, "O enunciado pergunta sobre concordância verbal.");
});

test("claims without a source-matched literal quote fail structural validation and remain pending", () => {
  const source = { id: "question:78", url: "https://banca.example.gov.br/prova.pdf", text: "Texto oficial da questão." };
  const candidate = {
    text: "Resposta.",
    claims: [{ text: "Afirmação sem prova.", evidence: [] }],
    references: [{ sourceId: source.id, url: source.url }],
    pedagogy: {
      steps: ["Passo um.", "Passo dois."],
      alternatives: [{ option: "A", analysis: "Análise A." }, { option: "B", analysis: "Análise B." }],
      takeaway: "Resumo pedagógico suficiente.",
      nextStep: "Pratique outra questão."
    }
  };
  const result = validateTutorCandidate(candidate, source);
  assert.equal(result.passed, false);
  assert.equal(result.claimEvidenceReview.status, "pending");
  assert.equal(result.claimEvidenceReview.items[0].evidence.length, 0);
});

test("rejects normalized-but-not-exact evidence quotes before human review persistence", () => {
  const source = {
    id: "question:79",
    url: "https://banca.example.gov.br/prova.pdf",
    text: "O prazo é de 10 dias."
  };
  const candidate = {
    text: "O prazo é de dez dias.",
    claims: [{
      text: "O prazo é de dez dias.",
      evidence: [{ sourceId: source.id, quote: "O prazo   é de 10 dias." }]
    }],
    references: [{ sourceId: source.id, url: source.url }],
    pedagogy: {
      steps: ["Leia o enunciado.", "Confira o prazo."],
      alternatives: [{ option: "A", analysis: "Análise A." }, { option: "B", analysis: "Análise B." }],
      takeaway: "Confira o prazo literalmente.",
      nextStep: "Resolva outra questão."
    }
  };
  const result = validateTutorCandidate(candidate, source);
  assert.equal(result.passed, false);
  assert.equal(result.claimEvidenceReview.items[0].evidence.length, 0);
  assert.equal(result.claimEvidenceReview.items[0].decision, "pending");
});

test("tutor mirrors published-question licensing and review eligibility despite service-role reads", () => {
  const base = { published: true, origin: "manual", review_status: "not_required", license_status: "permission_granted",
    license_proof_url: "https://publisher.example/permission.pdf" };
  assert.equal(isTutorQuestionEligibleByRights(base), true);
  assert.equal(isTutorQuestionEligibleByRights({ ...base, license_status: "public_domain", license_proof_url: null }), true);
  assert.equal(isTutorQuestionEligibleByRights({ ...base, license_status: "cc_by" }), true);
  assert.equal(isTutorQuestionEligibleByRights({ ...base, license_status: "cc_by_sa" }), true);
  assert.equal(isTutorQuestionEligibleByRights({ ...base, license_proof_url: null }), false);
  assert.equal(isTutorQuestionEligibleByRights({ ...base, license_proof_url: "http://publisher.example/permission.pdf" }), false);
  assert.equal(isTutorQuestionEligibleByRights({ ...base, license_proof_url: "https://user:pass@publisher.example/permission.pdf" }), false);
  assert.equal(isTutorQuestionEligibleByRights({ ...base, license_status: "restricted" }), false);
  assert.equal(isTutorQuestionEligibleByRights({ ...base, published: false }), false);

  assert.equal(isTutorQuestionEligibleByRights({
    published: true, origin: "ai_generated", review_status: "auto_approved", license_status: "original_content"
  }), true);
  assert.equal(isTutorQuestionEligibleByRights({
    published: true, origin: "ai_generated", review_status: "admin_approved", license_status: "original_content"
  }), true);
  assert.equal(isTutorQuestionEligibleByRights({
    published: true, origin: "ai_generated", review_status: "pending", license_status: "original_content"
  }), false);
  assert.equal(isTutorQuestionEligibleByRights({
    published: true, origin: "manual", review_status: "auto_approved", license_status: "original_content"
  }), false);

  assert.equal(isTutorQuestionEligibleByRights({
    published: true, origin: "exam_import", review_status: "auto_approved",
    license_status: "official_publication", rights_basis: "official_publication"
  }), true);
  assert.equal(isTutorQuestionEligibleByRights({
    published: true, origin: "exam_import", review_status: "pending",
    license_status: "official_publication", rights_basis: "official_publication"
  }), false);
  assert.equal(isTutorQuestionEligibleByRights({
    published: true, origin: "manual", review_status: "admin_approved",
    license_status: "official_publication", rights_basis: "official_publication"
  }), false);
});

import test from "node:test";
import assert from "node:assert/strict";
import { parseExamPages } from "./import-official-exam-pdf.mjs";
import {
  compareFieldWithOfficialSource,
  findLexicalSignals,
  auditQuestionRecords,
  buildFallbackSourceRows,
  findMissingSourceQuestions,
  classifyMissingSourceQuestions,
  getKnownOfficialAnswerKeyUrl,
  selectKnownOfficialAnswerKeySection,
  selectManifestOfficialAnswerKeySection,
  fetchAllAuditRows
} from "./audit-question-bank-text-quality.mjs";
import { selectAnswerKeySection, parseOfficialAnswerKeyVariants } from "./automatic-official-exam-ingestion.mjs";

test("paginação percorre todas as páginas respeitando o limite REST de 1000", async () => {
  const requested = [];
  const fetchImpl = async url => {
    const parsed = new URL(url);
    const offset = Number(parsed.searchParams.get("offset"));
    const limit = Number(parsed.searchParams.get("limit"));
    requested.push({ offset, limit });
    const data = offset === 0
      ? Array.from({ length: 1000 }, (_, index) => ({ id: index + 1 }))
      : Array.from({ length: 37 }, (_, index) => ({ id: 1001 + index }));
    return { ok: true, status: 200, text: async () => JSON.stringify(data.slice(0, limit)) };
  };
  const rows = await fetchAllAuditRows("https://example.test/rest/v1/study_questions", {}, {
    fetchImpl, pageSize: 1000, maxRows: 5000
  });
  assert.equal(rows.length, 1037);
  assert.deepEqual(requested, [{ offset: 0, limit: 1000 }, { offset: 1000, limit: 1000 }]);
});

test("paginação interrompe com erro explícito quando ultrapassa o limite de segurança", async () => {
  const fetchImpl = async url => {
    const parsed = new URL(url);
    const offset = Number(parsed.searchParams.get("offset"));
    const limit = Number(parsed.searchParams.get("limit"));
    const data = offset === 0 ? [{ id: 1 }, { id: 2 }]
      : offset === 2 ? [{ id: 3 }] : [{ id: 4 }];
    return { ok: true, status: 200, text: async () => JSON.stringify(data.slice(0, limit)) };
  };
  await assert.rejects(
    fetchAllAuditRows("https://example.test/rest/v1/study_questions", {}, {
      fetchImpl, pageSize: 2, maxRows: 3
    }),
    /limite de segurança de 3 linhas/
  );
});

test("identifica números de questões do PDF oficial ausentes no banco", () => {
  const parsed = [
    { source_page: 3, source_question_number: 1 },
    { source_page: 3, source_question_number: 2 },
    { source_page: 4, source_question_number: 3 }
  ];
  const databaseRows = [
    { source_page: 3, source_question_number: 1 },
    { source_page: 4, source_question_number: 3 }
  ];
  assert.deepEqual(findMissingSourceQuestions(parsed, databaseRows), [
    { sourcePage: 3, sourceQuestionNumber: 2 }
  ]);
  assert.deepEqual(findMissingSourceQuestions(parsed, []), [
    { sourcePage: 3, sourceQuestionNumber: 1 },
    { sourcePage: 3, sourceQuestionNumber: 2 },
    { sourcePage: 4, sourceQuestionNumber: 3 }
  ]);
  assert.deepEqual(findMissingSourceQuestions(parsed, [
    { published_question_id: 1, source_page: 3, source_question_number: 1 },
    { published_question_id: 2, source_page: 3, source_question_number: 2 },
    { published_question_id: 999, source_page: 4, source_question_number: 3 }
  ], new Map([["1", {}], ["2", {}]])), [
    { sourcePage: 4, sourceQuestionNumber: 3 }
  ]);
});

test("confirma correção quando apenas os espaços diferem da prova oficial", () => {
  const result = compareFieldWithOfficialSource(
    "ASecretariadeSegurançaPúblicacompeteporproverosuporte.",
    "A Secretaria de Segurança Pública compete por prover o suporte."
  );
  assert.equal(result.status, "source_confirmed_whitespace_only");
  assert.equal(result.nonWhitespaceContentPreserved, true);
  assert.equal(result.suggestedText, "A Secretaria de Segurança Pública compete por prover o suporte.");
});

test("não sugere correção automática quando letras ou conteúdo diferem", () => {
  const result = compareFieldWithOfficialSource(
    "O ato foi praticado pelo agente.",
    "O ato foi praticado pelo servidor."
  );
  assert.equal(result.status, "content_mismatch_manual_review");
  assert.equal(result.nonWhitespaceContentPreserved, false);
});

test("detector lexical gera sinais, mas não cria uma correção por conta própria", () => {
  const signals = findLexicalSignals("ASecretariadeSegurançaPúblicacompeteporproverosuporte.");
  assert.ok(signals.length > 0);
  assert.ok(signals[0].suggestedParts.length > 1);
});

test("a auditoria não aprova sinais lexicais quando não há PDF oficial", async () => {
  const questions = [{
    id: 10,
    prompt: "ASecretariadeSegurançaPúblicacompeteporproverosuporte.",
    options: [{ id: "a", text: "Alternativa válida e corretamente espaçada." }],
    explanation: "ASecretariadeSegurançaPúblicacompeteporproverosuporte.",
    published: true,
    origin: "ai_generated",
    review_status: "auto_approved"
  }];
  const report = await auditQuestionRecords(questions, []);
  assert.equal(report.summary.totalQuestions, 1);
  assert.equal(report.summary.questionsWithoutOfficialPdf, 1);
  assert.equal(report.findings[0].status, "no_official_pdf_source_manual_review");
  assert.ok(report.findings[0].lexicalSignals.some(signal => signal.field === "explanation"));
  assert.equal(report.summary.confirmedWhitespaceFields, 0);
});

test("só permite PDFs constantes do inventário auditável", async () => {
  const { getKnownOfficialPdfUrl } = await import("./audit-question-bank-text-quality.mjs");
  const official = "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf";
  assert.equal(getKnownOfficialPdfUrl(official), official);
  assert.equal(getKnownOfficialPdfUrl("https://evil.example/prova.pdf"), null);
  assert.equal(getKnownOfficialPdfUrl("https://conhecimento.fgv.br/sites/default/files/concursos/prova-nova.pdf"), null);
});

test("aceita apenas a origem Supabase do projeto EditalRadar", async () => {
  const { validateSupabaseBaseUrl } = await import("./audit-question-bank-text-quality.mjs");
  assert.equal(
    validateSupabaseBaseUrl("https://xrdtqbatynoofkjtjgeq.supabase.co").origin,
    "https://xrdtqbatynoofkjtjgeq.supabase.co"
  );
  assert.throws(() => validateSupabaseBaseUrl("https://evil.example"));
  assert.throws(() => validateSupabaseBaseUrl("http://xrdtqbatynoofkjtjgeq.supabase.co"));
});

const sourceFixtureCases = [
  { name: "questão dividida entre páginas", rows: [{ id: 101, source_page: 2, source_question_number: 7 }], report: { status: "completed_low_coverage", parsedQuestions: 8, sourceMatchedQuestions: 0, questionsLocatedInSource: 0, locationCoverageRatio: 0, verifiedForCoverage: false, manualReviews: 1 }, expectedVerified: 0 },
  { name: "número de questão duplicado", rows: [{ id: 102, source_page: 1, source_question_number: 4 }], report: { status: "completed_low_coverage", parsedQuestions: 6, sourceMatchedQuestions: 0, questionsLocatedInSource: 0, locationCoverageRatio: 0, verifiedForCoverage: false, manualReviews: 1 }, expectedVerified: 0 },
  { name: "alternativas ausentes", rows: [{ id: 103, source_page: 3, source_question_number: 9 }], report: { status: "completed_low_coverage", parsedQuestions: 5, sourceMatchedQuestions: 0, questionsLocatedInSource: 0, locationCoverageRatio: 0, verifiedForCoverage: false, manualReviews: 1 }, expectedVerified: 0 },
  { name: "PDF com hash divergente", rows: [{ id: 104, source_page: 1, source_question_number: 1 }], report: { status: "source_hash_mismatch", parsedQuestions: 0, sourceMatchedQuestions: 0, questionsLocatedInSource: 0, locationCoverageRatio: 0, verifiedForCoverage: false, manualReviews: 1 }, expectedVerified: 0 },
  { name: "PDF sem questões extraídas", rows: [{ id: 105, source_page: 1, source_question_number: 1 }], report: { status: "parsed_no_questions", parsedQuestions: 0, sourceMatchedQuestions: 0, questionsLocatedInSource: 0, locationCoverageRatio: 0, verifiedForCoverage: false, manualReviews: 1 }, expectedVerified: 0 }
];

test("fixtures de cobertura mantêm casos ambíguos ou incompletos fora de verificados", async () => {
  for (const scenario of sourceFixtureCases) {
    const question = { id: scenario.rows[0].id, prompt: "Enunciado", options: [], published: true };
    const importRow = {
      published_question_id: question.id,
      source_document_sha256: String(question.id).padStart(64, "0"),
      exam_pdf_url: "https://conhecimento.fgv.br/sites/default/files/concursos/b1101.pdf",
      source_page: scenario.rows[0].source_page,
      source_question_number: scenario.rows[0].source_question_number,
      status: "imported"
    };
    const report = await auditQuestionRecords([question], [importRow], {
      auditDocument: async () => ({ report: scenario.report, findings: [] })
    });
    assert.equal(report.summary.verifiedDocuments, scenario.expectedVerified, scenario.name);
    assert.equal(report.summary.questionsWithoutOfficialPdf, 1, scenario.name);
  }
});

const parserFixtureOptions = [
  "(A) Alternativa A com texto suficiente para ser identificada.",
  "(B) Alternativa B com texto suficiente para ser identificada.",
  "(C) Alternativa C com texto suficiente para ser identificada.",
  "(D) Alternativa D com texto suficiente para ser identificada."
];

test("parser real mantém questão que atravessa quebra de página", async () => {
  const pages = [
    { page: 1, text: ["QUESTÃO 10", "Este enunciado continua na página seguinte e descreve um caso hipotético.", "A análise deve considerar as regras aplicáveis ao contexto apresentado."].join("\n") },
    { page: 2, text: parserFixtureOptions.join("\n") }
  ];
  const parsed = parseExamPages(pages, "fixture-page-break", { questionFormat: "multiple_choice" });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].source_page, 1);
  assert.equal(parsed[0].source_question_number, 10);
  assert.equal(parsed[0].options.length, 4);
});

test("parser real rejeita número de questão duplicado na mesma página", async () => {
  const pages = [{ page: 4, text: [
    "QUESTÃO 7", "Primeiro enunciado suficientemente longo para ser uma questão de prova.",
    ...parserFixtureOptions,
    "QUESTÃO 7", "Segundo enunciado suficientemente longo para ser uma questão de prova.",
    ...parserFixtureOptions
  ].join("\n") }];
  const diagnostics = [];
  const parsed = parseExamPages(pages, "fixture-duplicate", { questionFormat: "multiple_choice", diagnostics });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].source_question_number, 7);
  assert.ok(diagnostics.some(item => item.rejectionReasons?.includes("duplicate_source_page_number")));
});

test("parser real rejeita questão com alternativas incompletas", async () => {
  const pages = [{ page: 5, text: [
    "QUESTÃO 11", "Enunciado suficientemente longo para validar o tamanho mínimo esperado.",
    "(A) Alternativa A com texto suficiente para ser identificada.",
      ].join("\n") }];
  const parsed = parseExamPages(pages, "fixture-missing-options", { questionFormat: "multiple_choice" });
  assert.equal(parsed.length, 0);
});


test("métricas contam campos de whitespace mesmo quando a questão também exige revisão", async () => {
  const question = { id: 77, prompt: "Texto", options: [], published: true };
  const importRow = {
    published_question_id: 77,
    source_document_sha256: "a".repeat(64),
    exam_pdf_url: "https://conhecimento.fgv.br/sites/default/files/concursos/b1101.pdf",
    source_page: 1,
    source_question_number: 1,
    status: "imported"
  };
  const report = await auditQuestionRecords([question], [importRow], {
    auditDocument: async () => ({
      report: { status: "completed", sourceMatchedQuestions: 1, questionsLocatedInSource: 1, locationCoverageRatio: 1, verifiedForCoverage: true, suggestions: 0, manualReviews: 1 },
      findings: [{ questionId: 77, status: "manual_review_content_mismatch", confirmedWhitespaceFieldCount: 1, fieldFindings: [{ field: "prompt", status: "source_confirmed_whitespace_only" }, { field: "option", status: "content_mismatch_manual_review" }] }]
    })
  });
  assert.equal(report.summary.confirmedWhitespaceFields, 1);
  assert.equal(report.summary.questionsWithConfirmedWhitespace, 1);
});

test("documento com baixa cobertura não conta como questão auditada com fonte", async () => {
  const question = { id: 88, prompt: "Texto", options: [], published: true };
  const importRow = { published_question_id: 88, source_document_sha256: "b".repeat(64), exam_pdf_url: "https://conhecimento.fgv.br/sites/default/files/concursos/b1101.pdf", source_page: 1, source_question_number: 1, status: "imported" };
  const report = await auditQuestionRecords([question], [importRow], {
    auditDocument: async () => ({ report: { status: "completed_low_coverage", parsedQuestions: 10, questionsLocatedInSource: 0, locationCoverageRatio: 0, verifiedForCoverage: false, sourceMatchedQuestions: 0, suggestions: 0, manualReviews: 1 }, findings: [] })
  });
  assert.equal(report.summary.verifiedDocuments, 0);
  assert.equal(report.summary.documentsWithLowCoverage, 1);
  assert.equal(report.summary.questionsWithoutOfficialPdf, 1);
});

test("usa metadados de origem da questão quando falta a linha de importação", () => {
  const officialUrl = "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf";
  const questions = [{
    id: 940,
    origin: "exam_import",
    board: "FGV",
    exam_name: "Polícia Civil do Estado do Paraná",
    exam_year: 2026,
    source_url: officialUrl,
    source_document_sha256: "a".repeat(64),
    source_page: 11,
    source_question_number: 25
  }];
  const rows = buildFallbackSourceRows(questions, []);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].published_question_id, 940);
  assert.equal(rows[0].exam_pdf_url, officialUrl);
  assert.equal(rows[0].source_document_sha256, "a".repeat(64));
  assert.equal(rows[0].source_page, 11);
  assert.equal(rows[0].source_question_number, 25);
});

test("não duplica fallback quando já existe vínculo de importação", () => {
  const questions = [{
    id: 940,
    origin: "exam_import",
    source_url: "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf",
    source_document_sha256: "a".repeat(64),
    source_page: 11,
    source_question_number: 25
  }];
  const imports = [{ published_question_id: 940, source_document_sha256: "a".repeat(64), source_page: 11, source_question_number: 25 }];
  assert.deepEqual(buildFallbackSourceRows(questions, imports), []);
});

test("recusa fallback com SHA, página ou número inválido", () => {
  const base = {
    id: 940,
    origin: "exam_import",
    source_url: "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf",
    source_document_sha256: "a".repeat(64),
    source_page: 11,
    source_question_number: 25
  };
  assert.deepEqual(buildFallbackSourceRows([{ ...base, source_document_sha256: "invalid" }], []), []);
  assert.deepEqual(buildFallbackSourceRows([{ ...base, source_page: 0 }], []), []);
  assert.deepEqual(buildFallbackSourceRows([{ ...base, source_question_number: 0 }], []), []);
});

test("audita questão com fonte declarada mesmo sem vínculo em study_exam_question_imports", async () => {
  const officialUrl = "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf";
  const question = {
    id: 940,
    origin: "exam_import",
    review_status: "manual_review",
    board: "FGV",
    exam_name: "Polícia Civil do Estado do Paraná",
    exam_year: 2026,
    prompt: "Texto oficial da questão com extensão suficiente para auditoria.",
    options: [{ id: "a", text: "Alternativa A" }, { id: "b", text: "Alternativa B" }],
    source_url: officialUrl,
    source_document_sha256: "a".repeat(64),
    source_page: 11,
    source_question_number: 25
  };
  let receivedRows = [];
  const report = await auditQuestionRecords([question], [], {
    auditDocument: async document => {
      receivedRows = document.rows;
      return {
        report: {
          sha256: document.hash,
          importedRows: document.rows.length,
          status: "completed",
          parsedQuestions: 1,
          sourceMatchedQuestions: 1,
          questionsLocatedInSource: 1,
          verifiedForCoverage: true,
          suggestions: 0,
          manualReviews: 0
        },
        findings: []
      };
    }
  });
  assert.equal(receivedRows.length, 1);
  assert.equal(receivedRows[0].published_question_id, 940);
  assert.equal(report.summary.questionsWithoutOfficialPdf, 0);
  assert.equal(report.summary.questionsWithUnverifiedPdfSource, 0);
  assert.equal(report.summary.sourceMatchedQuestions, 1);
  assert.equal(report.summary.manualReviewQuestions, 0);
  assert.equal(report.summary.sourceMetadataFallbackQuestions, 1);
});

test("distingue uma fonte declarada mas não verificável de uma questão sem fonte", async () => {
  const question = {
    id: 941,
    origin: "exam_import",
    prompt: "Texto oficial da questão com extensão suficiente para auditoria.",
    options: [{ id: "a", text: "Alternativa A" }, { id: "b", text: "Alternativa B" }],
    source_url: "https://example.invalid/prova.pdf",
    source_document_sha256: "b".repeat(64),
    source_page: 2,
    source_question_number: 7
  };
  const report = await auditQuestionRecords([question], [], {
    auditDocument: async document => ({
      report: {
        sha256: document.hash,
        importedRows: document.rows.length,
        status: "source_url_not_in_audit_allowlist",
        parsedQuestions: 0,
        sourceMatchedQuestions: 0,
        questionsLocatedInSource: 0,
        verifiedForCoverage: false,
        suggestions: 0,
        manualReviews: document.rows.length
      },
      findings: []
    })
  });
  assert.equal(report.summary.questionsWithoutOfficialPdf, 0);
  assert.equal(report.summary.questionsWithUnverifiedPdfSource, 1);
  assert.equal(report.summary.manualReviewQuestions, 1);
  assert.equal(report.findings[0].status, "source_link_not_auditable_manual_review");
});


test("DATAPREV Tipo 1 usa somente o gabarito definitivo oficial previamente associado", () => {
  const examUrl = "https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf";
  assert.equal(
    getKnownOfficialAnswerKeyUrl(examUrl),
    "https://conhecimento.fgv.br/sites/default/files/concursos/18.11-gabarito-definitivo_ajustado.pdf"
  );
  assert.equal(getKnownOfficialAnswerKeyUrl(examUrl.replace("tipo-1", "tipo-2")), null);
  assert.equal(getKnownOfficialAnswerKeyUrl("https://example.invalid/other-exam.pdf"), null);
});

test("DATAPREV usa fallback de seção somente para o par exato de PDFs oficiais", () => {
  const examUrl = "https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf";
  const keyUrl = "https://conhecimento.fgv.br/sites/default/files/concursos/18.11-gabarito-definitivo_ajustado.pdf";
  const sections = [
    { role: "Administração e Governança", bookletNumber: "1", answers: new Map([[63, "ANULADA"]]), parsedCount: 70 },
    { role: "Administração e Governança", bookletNumber: "2", answers: new Map([[63, "C"]]), parsedCount: 70 },
    { role: "Advocacia", bookletNumber: "1", answers: new Map([[63, "A"]]), parsedCount: 70 }
  ];
  const selected = selectKnownOfficialAnswerKeySection(examUrl, keyUrl, sections);
  assert.equal(selected.bookletNumber, "1");
  assert.equal(selected.answers.get(63), "ANULADA");
  assert.equal(selectKnownOfficialAnswerKeySection(examUrl.replace("tipo-1", "tipo-2"), keyUrl, sections), null);
  assert.equal(selectKnownOfficialAnswerKeySection(examUrl, "https://example.invalid/key.pdf", sections), null);
  assert.equal(selectKnownOfficialAnswerKeySection(examUrl, keyUrl, sections.slice(1)), null);
});

test("questão ausente do banco marcada ANULADA no gabarito não é contada como válida ausente", () => {
  const parsed = [
    { source_page: 8, source_question_number: 63 },
    { source_page: 8, source_question_number: 64 }
  ];
  const sourceRows = [{ published_question_id: 1, source_page: 1, source_question_number: 1 }];
  const questionById = new Map([["1", {}]]);
  const answerMap = new Map([[63, "ANULADA"], [64, "A"]]);
  const result = classifyMissingSourceQuestions(parsed, sourceRows, questionById, answerMap);
  assert.deepEqual(result.missingSourceQuestions, [{ sourcePage: 8, sourceQuestionNumber: 64 }]);
  assert.deepEqual(result.officiallyAnnulledMissingFromDatabase, [{ sourcePage: 8, sourceQuestionNumber: 63 }]);
  assert.deepEqual(result.annulledSourceQuestionsNotParsed, []);
});

test("questão anulada no gabarito, mas não extraída do caderno, continua sendo falha de cobertura", () => {
  const result = classifyMissingSourceQuestions(
    [{ source_page: 1, source_question_number: 1 }],
    [{ published_question_id: 1, source_page: 1, source_question_number: 1 }],
    new Map([["1", {}]]),
    new Map([[63, "ANULADA"]])
  );
  assert.deepEqual(result.missingSourceQuestions, []);
  assert.deepEqual(result.officiallyAnnulledMissingFromDatabase, []);
  assert.deepEqual(result.annulledSourceQuestionsNotParsed, [{ sourceQuestionNumber: 63 }]);
});

test("sem gabarito definitivo inequívoco, mantém a questão ausente como revisão conservadora", () => {
  const result = classifyMissingSourceQuestions(
    [{ source_page: 8, source_question_number: 63 }],
    [{ published_question_id: 1, source_page: 1, source_question_number: 1 }],
    new Map([["1", {}]]),
    null
  );
  assert.deepEqual(result.missingSourceQuestions, [{ sourcePage: 8, sourceQuestionNumber: 63 }]);
  assert.deepEqual(result.officiallyAnnulledMissingFromDatabase, []);
});

test("não associa seção de gabarito quando cargo ou tipo do caderno divergem", () => {
  const sections = [{
    role: "Administração e Governança",
    bookletNumber: "1",
    answers: new Map([[63, "ANULADA"]]),
    parsedCount: 1
  }];
  assert.equal(selectAnswerKeySection(
    { label: "Administração e Governança Tipo 2", url: "https://example.invalid/tipo-2.pdf" },
    { role_name: "Administração e Governança" },
    sections
  ), null);
  assert.equal(selectAnswerKeySection(
    { label: "Outro Cargo Tipo 1", url: "https://example.invalid/tipo-1.pdf" },
    { role_name: "Outro Cargo" },
    sections
  ), null);
});


test("resolve gabaritos definitivos do manifesto para PCPR, TCE-PE, CPNU2 e DATAPREV", () => {
  const urls = [
    ["https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf", "gabaritos-definitivos-v3.pdf"],
    ["https://conhecimento.fgv.br/sites/default/files/concursos/cns101-delegado-de-policia-cns101-tipo-4.pdf", "gabaritos-definitivos-v3.pdf"],
    ["https://conhecimento.fgv.br/sites/default/files/concursos/cns301-papiloscopista-policial-cns301-tipo-2.pdf", "gabaritos-definitivos-v3.pdf"],
    ["https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-controle-externo-contas-publicascns101-tipo-1.pdf", "gabarito_definitivo_tce-pe_retificado-17.07.2026.pdf"],
    ["https://conhecimento.fgv.br/sites/default/files/concursos/b1101.pdf", "cpnu_gabarito_oficial_definitivo_retificado_21.11.2025.pdf"],
    ["https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf", "18.11-gabarito-definitivo_ajustado.pdf"]
  ];
  for (const [examUrl, expectedFile] of urls) {
    assert.equal(getKnownOfficialAnswerKeyUrl(examUrl).split("/").at(-1), expectedFile);
  }
  assert.equal(getKnownOfficialAnswerKeyUrl("https://example.invalid/unknown.pdf"), null);
});

test("seleciona exclusivamente seção oficial por cargo, tipo e turno", () => {
  const cases = [
    {
      url: "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf",
      role: "Agente de Polícia Judiciária", booklet: "1", shift: "Turno Tarde"
    },
    {
      url: "https://conhecimento.fgv.br/sites/default/files/concursos/cns101-delegado-de-policia-cns101-tipo-4.pdf",
      role: "Delegado de Polícia", booklet: "4", shift: "Turno Tarde"
    },
    {
      url: "https://conhecimento.fgv.br/sites/default/files/concursos/cns301-papiloscopista-policial-cns301-tipo-2.pdf",
      role: "Papiloscopista Policial", booklet: "2", shift: "Turno Tarde"
    },
    {
      url: "https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-controle-externo-contas-publicascns101-tipo-1.pdf",
      role: "Analista de Controle Externo - Contas Públicas", booklet: "1", shift: "Manhã"
    },
    {
      url: "https://conhecimento.fgv.br/sites/default/files/concursos/b1101.pdf",
      role: "Bloco 1 - Seguridade Social: Saúde, Assistência Social e Previdência Social", booklet: "1", shift: ""
    },
    {
      url: "https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf",
      role: "Administração e Governança", booklet: "1", shift: ""
    }
  ];
  for (const item of cases) {
    const sections = [
      { role: item.role, bookletNumber: item.booklet, shift: item.shift, answers: new Map([[1, "A"]]), conflicts: [] },
      { role: item.role, bookletNumber: item.booklet === "1" ? "2" : "1", shift: item.shift, answers: new Map([[1, "B"]]), conflicts: [] }
    ];
    const selected = selectManifestOfficialAnswerKeySection(item.url, sections);
    assert.equal(selected?.bookletNumber, item.booklet, item.url);
    assert.equal(selectManifestOfficialAnswerKeySection(item.url, sections.slice(1)), null);
  }
});

test("parser FGV interpreta pares em linhas isoladas e asterisco como questão anulada", () => {
  const buildRows = (count, annulledNumbers) => Array.from({ length: count }, (_, index) =>
    (index + 1) + "\\n" + (annulledNumbers.includes(index + 1) ? "*" : "B")
  ).join("\\n");
  const fixtures = [
    { text: "Administração e Governança - 1\\n" + buildRows(70, [63]), expected: [63] },
    { text: "Agente de Polícia Judiciária - 1 - Turno Tarde\\n" + buildRows(100, [49, 79]), expected: [49, 79] },
    { text: "Analista de Controle Externo - Contas Públicas - 1 - Turno Manhã\\n" + buildRows(80, [7, 8, 41]), expected: [7, 8, 41] },
    { text: "Bloco 1 - Seguridade Social: Saúde, Assistência Social e Previdência Social - TIPO 1\\n" + buildRows(70, [63]), expected: [63] }
  ];
  const expectedCounts = [70, 100, 80, 70];
  fixtures.forEach((fixture, index) => {
    const sections = parseOfficialAnswerKeyVariants(fixture.text, "multiple_choice");
    assert.equal(sections.length, 1);
    assert.equal(sections[0].parsedCount, expectedCounts[index]);
    for (const number of fixture.expected) assert.equal(sections[0].answers.get(number), "ANULADA");
    assert.equal(sections[0].answers.get(1), "B");
  });
});ort test from "node:test";
import assert from "node:assert/strict";
import { parseExamPages } from "./import-official-exam-pdf.mjs";
import {
  compareFieldWithOfficialSource,
  findLexicalSignals,
  auditQuestionRecords,
  buildFallbackSourceRows,
  findMissingSourceQuestions,
  classifyMissingSourceQuestions,
  getKnownOfficialAnswerKeyUrl,
  selectKnownOfficialAnswerKeySection,
  selectManifestOfficialAnswerKeySection,
  fetchAllAuditRows
} from "./audit-question-bank-text-quality.mjs";
import { selectAnswerKeySection, parseOfficialAnswerKeyVariants } from "./automatic-official-exam-ingestion.mjs";

test("paginação percorre todas as páginas respeitando o limite REST de 1000", async () => {
  const requested = [];
  const fetchImpl = async url => {
    const parsed = new URL(url);
    const offset = Number(parsed.searchParams.get("offset"));
    const limit = Number(parsed.searchParams.get("limit"));
    requested.push({ offset, limit });
    const data = offset === 0
      ? Array.from({ length: 1000 }, (_, index) => ({ id: index + 1 }))
      : Array.from({ length: 37 }, (_, index) => ({ id: 1001 + index }));
    return { ok: true, status: 200, text: async () => JSON.stringify(data.slice(0, limit)) };
  };
  const rows = await fetchAllAuditRows("https://example.test/rest/v1/study_questions", {}, {
    fetchImpl, pageSize: 1000, maxRows: 5000
  });
  assert.equal(rows.length, 1037);
  assert.deepEqual(requested, [{ offset: 0, limit: 1000 }, { offset: 1000, limit: 1000 }]);
});

test("paginação interrompe com erro explícito quando ultrapassa o limite de segurança", async () => {
  const fetchImpl = async url => {
    const parsed = new URL(url);
    const offset = Number(parsed.searchParams.get("offset"));
    const limit = Number(parsed.searchParams.get("limit"));
    const data = offset === 0 ? [{ id: 1 }, { id: 2 }]
      : offset === 2 ? [{ id: 3 }] : [{ id: 4 }];
    return { ok: true, status: 200, text: async () => JSON.stringify(data.slice(0, limit)) };
  };
  await assert.rejects(
    fetchAllAuditRows("https://example.test/rest/v1/study_questions", {}, {
      fetchImpl, pageSize: 2, maxRows: 3
    }),
    /limite de segurança de 3 linhas/
  );
});

test("identifica números de questões do PDF oficial ausentes no banco", () => {
  const parsed = [
    { source_page: 3, source_question_number: 1 },
    { source_page: 3, source_question_number: 2 },
    { source_page: 4, source_question_number: 3 }
  ];
  const databaseRows = [
    { source_page: 3, source_question_number: 1 },
    { source_page: 4, source_question_number: 3 }
  ];
  assert.deepEqual(findMissingSourceQuestions(parsed, databaseRows), [
    { sourcePage: 3, sourceQuestionNumber: 2 }
  ]);
  assert.deepEqual(findMissingSourceQuestions(parsed, []), [
    { sourcePage: 3, sourceQuestionNumber: 1 },
    { sourcePage: 3, sourceQuestionNumber: 2 },
    { sourcePage: 4, sourceQuestionNumber: 3 }
  ]);
  assert.deepEqual(findMissingSourceQuestions(parsed, [
    { published_question_id: 1, source_page: 3, source_question_number: 1 },
    { published_question_id: 2, source_page: 3, source_question_number: 2 },
    { published_question_id: 999, source_page: 4, source_question_number: 3 }
  ], new Map([["1", {}], ["2", {}]])), [
    { sourcePage: 4, sourceQuestionNumber: 3 }
  ]);
});

test("confirma correção quando apenas os espaços diferem da prova oficial", () => {
  const result = compareFieldWithOfficialSource(
    "ASecretariadeSegurançaPúblicacompeteporproverosuporte.",
    "A Secretaria de Segurança Pública compete por prover o suporte."
  );
  assert.equal(result.status, "source_confirmed_whitespace_only");
  assert.equal(result.nonWhitespaceContentPreserved, true);
  assert.equal(result.suggestedText, "A Secretaria de Segurança Pública compete por prover o suporte.");
});

test("não sugere correção automática quando letras ou conteúdo diferem", () => {
  const result = compareFieldWithOfficialSource(
    "O ato foi praticado pelo agente.",
    "O ato foi praticado pelo servidor."
  );
  assert.equal(result.status, "content_mismatch_manual_review");
  assert.equal(result.nonWhitespaceContentPreserved, false);
});

test("detector lexical gera sinais, mas não cria uma correção por conta própria", () => {
  const signals = findLexicalSignals("ASecretariadeSegurançaPúblicacompeteporproverosuporte.");
  assert.ok(signals.length > 0);
  assert.ok(signals[0].suggestedParts.length > 1);
});

test("a auditoria não aprova sinais lexicais quando não há PDF oficial", async () => {
  const questions = [{
    id: 10,
    prompt: "ASecretariadeSegurançaPúblicacompeteporproverosuporte.",
    options: [{ id: "a", text: "Alternativa válida e corretamente espaçada." }],
    explanation: "ASecretariadeSegurançaPúblicacompeteporproverosuporte.",
    published: true,
    origin: "ai_generated",
    review_status: "auto_approved"
  }];
  const report = await auditQuestionRecords(questions, []);
  assert.equal(report.summary.totalQuestions, 1);
  assert.equal(report.summary.questionsWithoutOfficialPdf, 1);
  assert.equal(report.findings[0].status, "no_official_pdf_source_manual_review");
  assert.ok(report.findings[0].lexicalSignals.some(signal => signal.field === "explanation"));
  assert.equal(report.summary.confirmedWhitespaceFields, 0);
});

test("só permite PDFs constantes do inventário auditável", async () => {
  const { getKnownOfficialPdfUrl } = await import("./audit-question-bank-text-quality.mjs");
  const official = "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf";
  assert.equal(getKnownOfficialPdfUrl(official), official);
  assert.equal(getKnownOfficialPdfUrl("https://evil.example/prova.pdf"), null);
  assert.equal(getKnownOfficialPdfUrl("https://conhecimento.fgv.br/sites/default/files/concursos/prova-nova.pdf"), null);
});

test("aceita apenas a origem Supabase do projeto EditalRadar", async () => {
  const { validateSupabaseBaseUrl } = await import("./audit-question-bank-text-quality.mjs");
  assert.equal(
    validateSupabaseBaseUrl("https://xrdtqbatynoofkjtjgeq.supabase.co").origin,
    "https://xrdtqbatynoofkjtjgeq.supabase.co"
  );
  assert.throws(() => validateSupabaseBaseUrl("https://evil.example"));
  assert.throws(() => validateSupabaseBaseUrl("http://xrdtqbatynoofkjtjgeq.supabase.co"));
});

const sourceFixtureCases = [
  { name: "questão dividida entre páginas", rows: [{ id: 101, source_page: 2, source_question_number: 7 }], report: { status: "completed_low_coverage", parsedQuestions: 8, sourceMatchedQuestions: 0, questionsLocatedInSource: 0, locationCoverageRatio: 0, verifiedForCoverage: false, manualReviews: 1 }, expectedVerified: 0 },
  { name: "número de questão duplicado", rows: [{ id: 102, source_page: 1, source_question_number: 4 }], report: { status: "completed_low_coverage", parsedQuestions: 6, sourceMatchedQuestions: 0, questionsLocatedInSource: 0, locationCoverageRatio: 0, verifiedForCoverage: false, manualReviews: 1 }, expectedVerified: 0 },
  { name: "alternativas ausentes", rows: [{ id: 103, source_page: 3, source_question_number: 9 }], report: { status: "completed_low_coverage", parsedQuestions: 5, sourceMatchedQuestions: 0, questionsLocatedInSource: 0, locationCoverageRatio: 0, verifiedForCoverage: false, manualReviews: 1 }, expectedVerified: 0 },
  { name: "PDF com hash divergente", rows: [{ id: 104, source_page: 1, source_question_number: 1 }], report: { status: "source_hash_mismatch", parsedQuestions: 0, sourceMatchedQuestions: 0, questionsLocatedInSource: 0, locationCoverageRatio: 0, verifiedForCoverage: false, manualReviews: 1 }, expectedVerified: 0 },
  { name: "PDF sem questões extraídas", rows: [{ id: 105, source_page: 1, source_question_number: 1 }], report: { status: "parsed_no_questions", parsedQuestions: 0, sourceMatchedQuestions: 0, questionsLocatedInSource: 0, locationCoverageRatio: 0, verifiedForCoverage: false, manualReviews: 1 }, expectedVerified: 0 }
];

test("fixtures de cobertura mantêm casos ambíguos ou incompletos fora de verificados", async () => {
  for (const scenario of sourceFixtureCases) {
    const question = { id: scenario.rows[0].id, prompt: "Enunciado", options: [], published: true };
    const importRow = {
      published_question_id: question.id,
      source_document_sha256: String(question.id).padStart(64, "0"),
      exam_pdf_url: "https://conhecimento.fgv.br/sites/default/files/concursos/b1101.pdf",
      source_page: scenario.rows[0].source_page,
      source_question_number: scenario.rows[0].source_question_number,
      status: "imported"
    };
    const report = await auditQuestionRecords([question], [importRow], {
      auditDocument: async () => ({ report: scenario.report, findings: [] })
    });
    assert.equal(report.summary.verifiedDocuments, scenario.expectedVerified, scenario.name);
    assert.equal(report.summary.questionsWithoutOfficialPdf, 1, scenario.name);
  }
});

const parserFixtureOptions = [
  "(A) Alternativa A com texto suficiente para ser identificada.",
  "(B) Alternativa B com texto suficiente para ser identificada.",
  "(C) Alternativa C com texto suficiente para ser identificada.",
  "(D) Alternativa D com texto suficiente para ser identificada."
];

test("parser real mantém questão que atravessa quebra de página", async () => {
  const pages = [
    { page: 1, text: ["QUESTÃO 10", "Este enunciado continua na página seguinte e descreve um caso hipotético.", "A análise deve considerar as regras aplicáveis ao contexto apresentado."].join("\n") },
    { page: 2, text: parserFixtureOptions.join("\n") }
  ];
  const parsed = parseExamPages(pages, "fixture-page-break", { questionFormat: "multiple_choice" });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].source_page, 1);
  assert.equal(parsed[0].source_question_number, 10);
  assert.equal(parsed[0].options.length, 4);
});

test("parser real rejeita número de questão duplicado na mesma página", async () => {
  const pages = [{ page: 4, text: [
    "QUESTÃO 7", "Primeiro enunciado suficientemente longo para ser uma questão de prova.",
    ...parserFixtureOptions,
    "QUESTÃO 7", "Segundo enunciado suficientemente longo para ser uma questão de prova.",
    ...parserFixtureOptions
  ].join("\n") }];
  const diagnostics = [];
  const parsed = parseExamPages(pages, "fixture-duplicate", { questionFormat: "multiple_choice", diagnostics });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].source_question_number, 7);
  assert.ok(diagnostics.some(item => item.rejectionReasons?.includes("duplicate_source_page_number")));
});

test("parser real rejeita questão com alternativas incompletas", async () => {
  const pages = [{ page: 5, text: [
    "QUESTÃO 11", "Enunciado suficientemente longo para validar o tamanho mínimo esperado.",
    "(A) Alternativa A com texto suficiente para ser identificada.",
      ].join("\n") }];
  const parsed = parseExamPages(pages, "fixture-missing-options", { questionFormat: "multiple_choice" });
  assert.equal(parsed.length, 0);
});


test("métricas contam campos de whitespace mesmo quando a questão também exige revisão", async () => {
  const question = { id: 77, prompt: "Texto", options: [], published: true };
  const importRow = {
    published_question_id: 77,
    source_document_sha256: "a".repeat(64),
    exam_pdf_url: "https://conhecimento.fgv.br/sites/default/files/concursos/b1101.pdf",
    source_page: 1,
    source_question_number: 1,
    status: "imported"
  };
  const report = await auditQuestionRecords([question], [importRow], {
    auditDocument: async () => ({
      report: { status: "completed", sourceMatchedQuestions: 1, questionsLocatedInSource: 1, locationCoverageRatio: 1, verifiedForCoverage: true, suggestions: 0, manualReviews: 1 },
      findings: [{ questionId: 77, status: "manual_review_content_mismatch", confirmedWhitespaceFieldCount: 1, fieldFindings: [{ field: "prompt", status: "source_confirmed_whitespace_only" }, { field: "option", status: "content_mismatch_manual_review" }] }]
    })
  });
  assert.equal(report.summary.confirmedWhitespaceFields, 1);
  assert.equal(report.summary.questionsWithConfirmedWhitespace, 1);
});

test("documento com baixa cobertura não conta como questão auditada com fonte", async () => {
  const question = { id: 88, prompt: "Texto", options: [], published: true };
  const importRow = { published_question_id: 88, source_document_sha256: "b".repeat(64), exam_pdf_url: "https://conhecimento.fgv.br/sites/default/files/concursos/b1101.pdf", source_page: 1, source_question_number: 1, status: "imported" };
  const report = await auditQuestionRecords([question], [importRow], {
    auditDocument: async () => ({ report: { status: "completed_low_coverage", parsedQuestions: 10, questionsLocatedInSource: 0, locationCoverageRatio: 0, verifiedForCoverage: false, sourceMatchedQuestions: 0, suggestions: 0, manualReviews: 1 }, findings: [] })
  });
  assert.equal(report.summary.verifiedDocuments, 0);
  assert.equal(report.summary.documentsWithLowCoverage, 1);
  assert.equal(report.summary.questionsWithoutOfficialPdf, 1);
});

test("usa metadados de origem da questão quando falta a linha de importação", () => {
  const officialUrl = "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf";
  const questions = [{
    id: 940,
    origin: "exam_import",
    board: "FGV",
    exam_name: "Polícia Civil do Estado do Paraná",
    exam_year: 2026,
    source_url: officialUrl,
    source_document_sha256: "a".repeat(64),
    source_page: 11,
    source_question_number: 25
  }];
  const rows = buildFallbackSourceRows(questions, []);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].published_question_id, 940);
  assert.equal(rows[0].exam_pdf_url, officialUrl);
  assert.equal(rows[0].source_document_sha256, "a".repeat(64));
  assert.equal(rows[0].source_page, 11);
  assert.equal(rows[0].source_question_number, 25);
});

test("não duplica fallback quando já existe vínculo de importação", () => {
  const questions = [{
    id: 940,
    origin: "exam_import",
    source_url: "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf",
    source_document_sha256: "a".repeat(64),
    source_page: 11,
    source_question_number: 25
  }];
  const imports = [{ published_question_id: 940, source_document_sha256: "a".repeat(64), source_page: 11, source_question_number: 25 }];
  assert.deepEqual(buildFallbackSourceRows(questions, imports), []);
});

test("recusa fallback com SHA, página ou número inválido", () => {
  const base = {
    id: 940,
    origin: "exam_import",
    source_url: "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf",
    source_document_sha256: "a".repeat(64),
    source_page: 11,
    source_question_number: 25
  };
  assert.deepEqual(buildFallbackSourceRows([{ ...base, source_document_sha256: "invalid" }], []), []);
  assert.deepEqual(buildFallbackSourceRows([{ ...base, source_page: 0 }], []), []);
  assert.deepEqual(buildFallbackSourceRows([{ ...base, source_question_number: 0 }], []), []);
});

test("audita questão com fonte declarada mesmo sem vínculo em study_exam_question_imports", async () => {
  const officialUrl = "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf";
  const question = {
    id: 940,
    origin: "exam_import",
    review_status: "manual_review",
    board: "FGV",
    exam_name: "Polícia Civil do Estado do Paraná",
    exam_year: 2026,
    prompt: "Texto oficial da questão com extensão suficiente para auditoria.",
    options: [{ id: "a", text: "Alternativa A" }, { id: "b", text: "Alternativa B" }],
    source_url: officialUrl,
    source_document_sha256: "a".repeat(64),
    source_page: 11,
    source_question_number: 25
  };
  let receivedRows = [];
  const report = await auditQuestionRecords([question], [], {
    auditDocument: async document => {
      receivedRows = document.rows;
      return {
        report: {
          sha256: document.hash,
          importedRows: document.rows.length,
          status: "completed",
          parsedQuestions: 1,
          sourceMatchedQuestions: 1,
          questionsLocatedInSource: 1,
          verifiedForCoverage: true,
          suggestions: 0,
          manualReviews: 0
        },
        findings: []
      };
    }
  });
  assert.equal(receivedRows.length, 1);
  assert.equal(receivedRows[0].published_question_id, 940);
  assert.equal(report.summary.questionsWithoutOfficialPdf, 0);
  assert.equal(report.summary.questionsWithUnverifiedPdfSource, 0);
  assert.equal(report.summary.sourceMatchedQuestions, 1);
  assert.equal(report.summary.manualReviewQuestions, 0);
  assert.equal(report.summary.sourceMetadataFallbackQuestions, 1);
});

test("distingue uma fonte declarada mas não verificável de uma questão sem fonte", async () => {
  const question = {
    id: 941,
    origin: "exam_import",
    prompt: "Texto oficial da questão com extensão suficiente para auditoria.",
    options: [{ id: "a", text: "Alternativa A" }, { id: "b", text: "Alternativa B" }],
    source_url: "https://example.invalid/prova.pdf",
    source_document_sha256: "b".repeat(64),
    source_page: 2,
    source_question_number: 7
  };
  const report = await auditQuestionRecords([question], [], {
    auditDocument: async document => ({
      report: {
        sha256: document.hash,
        importedRows: document.rows.length,
        status: "source_url_not_in_audit_allowlist",
        parsedQuestions: 0,
        sourceMatchedQuestions: 0,
        questionsLocatedInSource: 0,
        verifiedForCoverage: false,
        suggestions: 0,
        manualReviews: document.rows.length
      },
      findings: []
    })
  });
  assert.equal(report.summary.questionsWithoutOfficialPdf, 0);
  assert.equal(report.summary.questionsWithUnverifiedPdfSource, 1);
  assert.equal(report.summary.manualReviewQuestions, 1);
  assert.equal(report.findings[0].status, "source_link_not_auditable_manual_review");
});


test("DATAPREV Tipo 1 usa somente o gabarito definitivo oficial previamente associado", () => {
  const examUrl = "https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf";
  assert.equal(
    getKnownOfficialAnswerKeyUrl(examUrl),
    "https://conhecimento.fgv.br/sites/default/files/concursos/18.11-gabarito-definitivo_ajustado.pdf"
  );
  assert.equal(getKnownOfficialAnswerKeyUrl(examUrl.replace("tipo-1", "tipo-2")), null);
  assert.equal(getKnownOfficialAnswerKeyUrl("https://example.invalid/other-exam.pdf"), null);
});

test("DATAPREV usa fallback de seção somente para o par exato de PDFs oficiais", () => {
  const examUrl = "https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf";
  const keyUrl = "https://conhecimento.fgv.br/sites/default/files/concursos/18.11-gabarito-definitivo_ajustado.pdf";
  const sections = [
    { role: "Administração e Governança", bookletNumber: "1", answers: new Map([[63, "ANULADA"]]), parsedCount: 70 },
    { role: "Administração e Governança", bookletNumber: "2", answers: new Map([[63, "C"]]), parsedCount: 70 },
    { role: "Advocacia", bookletNumber: "1", answers: new Map([[63, "A"]]), parsedCount: 70 }
  ];
  const selected = selectKnownOfficialAnswerKeySection(examUrl, keyUrl, sections);
  assert.equal(selected.bookletNumber, "1");
  assert.equal(selected.answers.get(63), "ANULADA");
  assert.equal(selectKnownOfficialAnswerKeySection(examUrl.replace("tipo-1", "tipo-2"), keyUrl, sections), null);
  assert.equal(selectKnownOfficialAnswerKeySection(examUrl, "https://example.invalid/key.pdf", sections), null);
  assert.equal(selectKnownOfficialAnswerKeySection(examUrl, keyUrl, sections.slice(1)), null);
});

test("questão ausente do banco marcada ANULADA no gabarito não é contada como válida ausente", () => {
  const parsed = [
    { source_page: 8, source_question_number: 63 },
    { source_page: 8, source_question_number: 64 }
  ];
  const sourceRows = [{ published_question_id: 1, source_page: 1, source_question_number: 1 }];
  const questionById = new Map([["1", {}]]);
  const answerMap = new Map([[63, "ANULADA"], [64, "A"]]);
  const result = classifyMissingSourceQuestions(parsed, sourceRows, questionById, answerMap);
  assert.deepEqual(result.missingSourceQuestions, [{ sourcePage: 8, sourceQuestionNumber: 64 }]);
  assert.deepEqual(result.officiallyAnnulledMissingFromDatabase, [{ sourcePage: 8, sourceQuestionNumber: 63 }]);
  assert.deepEqual(result.annulledSourceQuestionsNotParsed, []);
});

test("questão anulada no gabarito, mas não extraída do caderno, continua sendo falha de cobertura", () => {
  const result = classifyMissingSourceQuestions(
    [{ source_page: 1, source_question_number: 1 }],
    [{ published_question_id: 1, source_page: 1, source_question_number: 1 }],
    new Map([["1", {}]]),
    new Map([[63, "ANULADA"]])
  );
  assert.deepEqual(result.missingSourceQuestions, []);
  assert.deepEqual(result.officiallyAnnulledMissingFromDatabase, []);
  assert.deepEqual(result.annulledSourceQuestionsNotParsed, [{ sourceQuestionNumber: 63 }]);
});

test("sem gabarito definitivo inequívoco, mantém a questão ausente como revisão conservadora", () => {
  const result = classifyMissingSourceQuestions(
    [{ source_page: 8, source_question_number: 63 }],
    [{ published_question_id: 1, source_page: 1, source_question_number: 1 }],
    new Map([["1", {}]]),
    null
  );
  assert.deepEqual(result.missingSourceQuestions, [{ sourcePage: 8, sourceQuestionNumber: 63 }]);
  assert.deepEqual(result.officiallyAnnulledMissingFromDatabase, []);
});

test("não associa seção de gabarito quando cargo ou tipo do caderno divergem", () => {
  const sections = [{
    role: "Administração e Governança",
    bookletNumber: "1",
    answers: new Map([[63, "ANULADA"]]),
    parsedCount: 1
  }];
  assert.equal(selectAnswerKeySection(
    { label: "Administração e Governança Tipo 2", url: "https://example.invalid/tipo-2.pdf" },
    { role_name: "Administração e Governança" },
    sections
  ), null);
  assert.equal(selectAnswerKeySection(
    { label: "Outro Cargo Tipo 1", url: "https://example.invalid/tipo-1.pdf" },
    { role_name: "Outro Cargo" },
    sections
  ), null);
});


test("resolve gabaritos definitivos do manifesto para PCPR, TCE-PE, CPNU2 e DATAPREV", () => {
  const urls = [
    ["https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf", "gabaritos-definitivos-v3.pdf"],
    ["https://conhecimento.fgv.br/sites/default/files/concursos/cns101-delegado-de-policia-cns101-tipo-4.pdf", "gabaritos-definitivos-v3.pdf"],
    ["https://conhecimento.fgv.br/sites/default/files/concursos/cns301-papiloscopista-policial-cns301-tipo-2.pdf", "gabaritos-definitivos-v3.pdf"],
    ["https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-controle-externo-contas-publicascns101-tipo-1.pdf", "gabarito_definitivo_tce-pe_retificado-17.07.2026.pdf"],
    ["https://conhecimento.fgv.br/sites/default/files/concursos/b1101.pdf", "cpnu_gabarito_oficial_definitivo_retificado_21.11.2025.pdf"],
    ["https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf", "18.11-gabarito-definitivo_ajustado.pdf"]
  ];
  for (const [examUrl, expectedFile] of urls) {
    assert.equal(getKnownOfficialAnswerKeyUrl(examUrl).split("/").at(-1), expectedFile);
  }
  assert.equal(getKnownOfficialAnswerKeyUrl("https://example.invalid/unknown.pdf"), null);
});

test("seleciona exclusivamente seção oficial por cargo, tipo e turno", () => {
  const cases = [
    {
      url: "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf",
      role: "Agente de Polícia Judiciária", booklet: "1", shift: "Turno Tarde"
    },
    {
      url: "https://conhecimento.fgv.br/sites/default/files/concursos/cns101-delegado-de-policia-cns101-tipo-4.pdf",
      role: "Delegado de Polícia", booklet: "4", shift: "Turno Tarde"
    },
    {
      url: "https://conhecimento.fgv.br/sites/default/files/concursos/cns301-papiloscopista-policial-cns301-tipo-2.pdf",
      role: "Papiloscopista Policial", booklet: "2", shift: "Turno Tarde"
    },
    {
      url: "https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-controle-externo-contas-publicascns101-tipo-1.pdf",
      role: "Analista de Controle Externo - Contas Públicas", booklet: "1", shift: "Manhã"
    },
    {
      url: "https://conhecimento.fgv.br/sites/default/files/concursos/b1101.pdf",
      role: "Bloco 1 - Seguridade Social: Saúde, Assistência Social e Previdência Social", booklet: "1", shift: ""
    },
    {
      url: "https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf",
      role: "Administração e Governança", booklet: "1", shift: ""
    }
  ];
  for (const item of cases) {
    const sections = [
      { role: item.role, bookletNumber: item.booklet, shift: item.shift, answers: new Map([[1, "A"]]), conflicts: [] },
      { role: item.role, bookletNumber: item.booklet === "1" ? "2" : "1", shift: item.shift, answers: new Map([[1, "B"]]), conflicts: [] }
    ];
    const selected = selectManifestOfficialAnswerKeySection(item.url, sections);
    assert.equal(selected?.bookletNumber, item.booklet, item.url);
    assert.equal(selectManifestOfficialAnswerKeySection(item.url, sections.slice(1)), null);
  }
});

test("parser FGV interpreta pares em linhas isoladas e asterisco como questão anulada", () => {
  const buildRows = count => Array.from({ length: count }, (_, index) =>
    (index + 1) + "\\n" + ([49, 63, 79].includes(index + 1) ? "*" : "B")
  ).join("\\n");
  const fixtures = [
    "Administração e Governança - 1\\n" + buildRows(70),
    "Agente de Polícia Judiciária - 1 - Turno Tarde\\n" + buildRows(100),
    "Analista de Controle Externo - Contas Públicas - 1 - Turno Manhã\\n" + buildRows(80),
    "Bloco 1 - Seguridade Social: Saúde, Assistência Social e Previdência Social - TIPO 1\\n" + buildRows(70)
  ];
  const expected = [70, 100, 80, 70];
  fixtures.forEach((fixture, index) => {
    const sections = parseOfficialAnswerKeyVariants(fixture, "multiple_choice");
    assert.equal(sections.length, 1);
    assert.equal(sections[0].parsedCount, expected[index]);
    assert.equal(sections[0].answers.get(63), "ANULADA");
  });
});

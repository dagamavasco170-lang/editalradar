import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildImportManifest,
  formatChemicalFormulaText,
  normalizeQuestionText,
  hasSuspiciousWordSpacing,
  findPortugueseDictionarySegmentation,
  hasMissingSpacesAfterPunctuation,
  scoreTextSpacingQuality,
  stripKnownExamPageArtifacts,
  parseTesseractTsv,
  reconstructTesseractColumns,
  selectBestImageOcrPass,
  parseExamPages,
  hasQuestionStartMarkerInOcrText,
  ocrPreservesQuestionStructure,
  splitPdfColumns,
  sha256,
  scoreQuestionExtraction,
  removeQuestionLayoutRules,
  filterOversizedHeadingLines,
  buildAdaptiveOcrPlan,
  createAdaptiveOcrLearningState,
} from "./import-official-exam-pdf.mjs";
import { buildExamIngestionQualityReview } from "./exam-ingestion-quality.mjs";

const documentHash = sha256("sample-pdf-document");
const samplePages = [{
  page: 3,
  text: [
    "QUESTÃO 01",
    "Assinale a alternativa que apresenta a regra correta para o caso descrito no enunciado.",
    "(A) Primeira alternativa com conteúdo suficientemente extenso.",
    "(B) Segunda alternativa com conteúdo suficientemente extenso.",
    "(C) Terceira alternativa com conteúdo suficientemente extenso.",
    "(D) Quarta alternativa com conteúdo suficientemente extenso.",
    "2. Julgue a afirmação a seguir conforme o texto apresentado pela banca examinadora.",
    "A) A primeira proposição está correta conforme as regras aplicáveis.",
    "B) A segunda proposição está correta conforme as regras aplicáveis."
  ].join("\n")
}];

const metadata = {
  board: "Cebraspe",
  exam_name: "Concurso de teste",
  exam_year: 2025,
  discipline: "Língua Portuguesa",
  source_url: "https://www.cebraspe.org.br/concursos/exemplo",
  exam_pdf_url: "https://cdn.cebraspe.org.br/concursos/exemplo/prova.pdf",
  rights_basis: "official_publication",
  official_release_verified: true,
  question_format: "multiple_choice"
};

test("seleciona o melhor resultado de OCR entre diferentes segmentações da mesma imagem", () => {
  const selected = selectBestImageOcrPass([
    { psm: 3, text: "texto inicial", meanConfidence: 84, words: 30 },
    { psm: 6, text: "texto mais legível", meanConfidence: 96, words: 28 },
    { psm: 11, text: "texto parcial", meanConfidence: 90, words: 40 }
  ]);
  assert.equal(selected.psm, 6);
  assert.equal(selected.meanConfidence, 96);
  assert.equal(selectBestImageOcrPass([]).text, "");
});

test("prefere OCR com questões e alternativas válidas a uma passagem de alta confiança sem estrutura", () => {
  const structured = [
    "QUESTÃO 01",
    "Assinale a alternativa correta sobre a administração pública.",
    "(A) Primeira alternativa suficientemente extensa.",
    "(B) Segunda alternativa suficientemente extensa.",
    "(C) Terceira alternativa suficientemente extensa.",
    "(D) Quarta alternativa suficientemente extensa."
  ].join("\n");
  const selected = selectBestImageOcrPass([
    { psm: 6, text: "texto reconhecido sem marcadores ou alternativas", meanConfidence: 98, words: 35 },
    { psm: 3, text: structured, meanConfidence: 86, words: 42 }
  ]);
  assert.equal(selected.psm, 3);
  assert.equal(selected.structuralQuestionCount, 1);
  assert.equal(selected.structuralOptionCount, 4);
});

test("número de telefone acima do limite oficial não divide questão nem vira item falso", () => {
  const diagnostics = [];
  const pages = [{
    page: 4,
    text: [
      "3",
      "Considerando o cartaz de denúncia apresentado, assinale a informação correta.",
      "DISQUE DENÚNCIA",
      "181",
      "A) O telefone indicado permite comunicar uma ocorrência à autoridade competente.",
      "B) O número indicado corresponde ao atendimento de emergência.",
      "C) O cartaz informa exclusivamente um endereço eletrônico oficial.",
      "D) A mensagem solicita o envio de documentos pessoais por telefone.",
      "E) O cartaz apresenta um canal para denúncias.",
      "4",
      "Assinale a alternativa correta sobre o procedimento administrativo descrito.",
      "A) A providência deve observar as regras legais aplicáveis ao caso concreto.",
      "B) O procedimento dispensa motivação e publicidade dos atos administrativos.",
      "C) A autoridade pode agir sem observar os limites de sua competência.",
      "D) A decisão não precisa considerar os fatos apresentados no processo.",
      "E) O ato administrativo é sempre imune a controle."
    ].join("\n")
  }];
  const questions = parseExamPages(pages, documentHash, {
    maxQuestionNumber: 100,
    diagnostics,
    preserveRejectedCandidates: true
  });
  assert.deepEqual(questions.map(item => item.source_question_number), [3, 4]);
  assert.deepEqual(questions[0].options.map(item => item.id), ["a", "b", "c", "d", "e"]);
  assert.match(questions[0].prompt, /181/);
  assert.ok(diagnostics.some(item =>
    item.questionNumber === 181
      && item.rejectionReasons?.includes("question_number_exceeds_official_key_range")
  ));
});

test("propaga menor confiança e páginas de OCR quando a questão atravessa páginas", () => {
  const pages = [
    {
      page: 1,
      text: [
        "1. O candidato deverá analisar a situação descrita e identificar a providência administrativa adequada.",
        "(A) Adotar a providência prevista na norma aplicável ao caso concreto."
      ].join("\n"),
      extractionMode: "rendered_page_image_ocr",
      ocrUsed: true,
      ocrConfidence: 98,
      ocrWordCount: 24
    },
    {
      page: 2,
      text: [
        "(B) Ignorar a legislação e decidir com base apenas na preferência pessoal.",
        "(C) Delegar a decisão sem verificar a competência administrativa.",
        "(D) Suspender automaticamente todos os atos do procedimento."
      ].join("\n"),
      extractionMode: "rendered_page_image_ocr",
      ocrUsed: true,
      ocrConfidence: 81,
      ocrWordCount: 30
    }
  ];
  const questions = parseExamPages(pages, documentHash);
  assert.equal(questions.length, 1);
  assert.deepEqual(questions[0].ocr_pages, [1, 2]);
  assert.equal(questions[0].ocr_confidence, 81);
  assert.equal(questions[0].ocr_failed, true);
});

test("qualidade sinaliza páginas sem OCR de imagem, OCR falho e baixa confiança", () => {
  const review = buildExamIngestionQualityReview({
    pages: [
      { page: 1, text: "Texto legível reconhecido na imagem desta página.", extractionMode: "rendered_page_image_ocr", ocrUsed: true, ocrConfidence: 98 },
      { page: 2, text: "", extractionMode: "rendered_page_image_ocr", ocrUsed: true, ocrConfidence: 0, ocrFailed: true },
      { page: 3, text: "Texto lido por caminho não autorizado.", extractionMode: "native_pdf_text", ocrUsed: false, ocrConfidence: 0 }
    ],
    questions: [],
    diagnostics: [],
    requireImageOcr: true
  });
  const codes = review.flags.map(flag => flag.code);
  assert.ok(codes.includes("image_ocr_coverage_incomplete"));
  assert.ok(codes.includes("image_ocr_failed"));
  assert.ok(codes.includes("low_confidence_ocr"));
  assert.equal(review.autoPublishAllowed, false);
});

test("prioriza a extração PDF com mais números de questão distintos", () => {
  const layoutQuestions = [
    { source_question_number: 1 },
    { source_question_number: 2 },
    { source_question_number: 2 }
  ];
  const rawQuestions = [
    { source_question_number: 1 },
    { source_question_number: 2 },
    { source_question_number: 3 }
  ];
  assert.ok(scoreQuestionExtraction(rawQuestions) > scoreQuestionExtraction(layoutQuestions));
});

test("recupera marcador sequencial de questão colado à alternativa E sem aprovar a divisão", () => {
  const pages = [{
    page: 8,
    text: [
      "35",
      "Sobre métodos de Aprendizado de Máquina, analise as afirmativas a seguir e assinale V ou F.",
      "(A) Primeira sequência suficientemente longa para compor a alternativa.",
      "(B) Segunda sequência suficientemente longa para compor a alternativa.",
      "(C) Terceira sequência suficientemente longa para compor a alternativa.",
      "(D) Quarta sequência suficientemente longa para compor a alternativa.",
      "(E) F-F-V. Legislação Acerca de Segurança da Informação e Proteção de Dados 36 Uma universidade federal, visando modernizar e dar celeridade ao processo de inscrição de seu novo concurso público, decidiu desenvolver um sistema de inscrição inteligente.",
      "(A) Alternativa A da questão seguinte, com texto suficiente para revisão.",
      "(B) Alternativa B da questão seguinte, com texto suficiente para revisão.",
      "(C) Alternativa C da questão seguinte, com texto suficiente para revisão.",
      "(D) Alternativa D da questão seguinte, com texto suficiente para revisão.",
      "(E) Alternativa E da questão seguinte, com texto suficiente para revisão."
    ].join("\n")
  }];
  const rows = parseExamPages(pages, documentHash, { preserveRejectedCandidates: true });
  assert.deepEqual(rows.map(row => row.source_question_number), [35, 36]);
  assert.ok(rows[0].extraction_flags.includes("inline_question_boundary_recovered"));
  assert.ok(rows[1].extraction_flags.includes("inline_question_boundary_recovered"));
  assert.equal(rows[1].prompt.startsWith("Uma universidade federal"), true);
  assert.equal(rows[1].options.length, 5);
  assert.equal(rows[0].extraction_status, "needs_review");
  assert.equal(rows[1].extraction_status, "needs_review");
});

test("marca possível corrupção OCR de conectivos lógicos para revisão humana", () => {
  const rows = parseExamPages([{
    page: 6,
    text: [
      "28",
      "Considere as proposições p e q e a lógica proposicional para representar o acionamento de alerta.",
      "(A) [(pVq)A-r]v(pAq)",
      "(B) [(pAq)A-r]v(pAq)",
      "(C) [pVq]A-r",
      "(D) [(pVq)V-r]v(pAq)",
      "(E) [(pvq)A-r]A(pvq)"
    ].join("\n"),
    ocrUsed: true,
    ocrConfidence: 95
  }], documentHash, { preserveRejectedCandidates: true });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].extraction_status, "needs_review");
  assert.ok(rows[0].extraction_flags.includes("possible_logical_symbol_corruption"));
});

test("remove rodapés de cadernos FGV colados às alternativas", () => {
  const cases = [
    ["Alternativa correta. POLÍCIA CIVIL DO PARANÁ FGV CONHECIMENTO CNS201 - AGENTE DE POLÍCIA JUDICIÁRIA – TARDE TIPO 2 – PÁGINA 11 Raciocínio Lógico-matemático", "Alternativa correta."],
    ["Alternativa correta. DATAPREV - EMPRESA DE TECNOLOGIA E INFORMAÇÕES DA PREVIDÊNCIA FGV CONHECIMENTO Raciocínio lógico-matemático", "Alternativa correta."],
    ["Alternativa correta. TRIBUNAL DE CONTAS DO ESTADO DE PERNAMBUCO FGV CONHECIMENTO Estatística", "Alternativa correta."],
    ["Alternativa correta. Concurso Público Nacional Unificado - 2ª Edição FGV Conhecimento Eixo Temático 2 - Saúde", "Alternativa correta."],
    ["Alternativa correta. Analista de Controle Externo – Contas Públicas – MANHÃ TIPO BRANCA – PÁGINA 3", "Alternativa correta."],
    ["Alternativa correta. Bloco Temático 1 Página 3 CONHECIMENTOS ESPECÍFICOS", "Alternativa correta."]
  ];
  for (const [input, expected] of cases) {
    assert.equal(stripKnownExamPageArtifacts(input), expected);
  }

  const pages = [{
    page: 11,
    text: [
      "QUESTÃO 01",
      "Enunciado completo de teste para validar a remoção de rodapé da última alternativa.",
      "(A) Primeira alternativa suficientemente longa para a validação estrutural.",
      "(B) Segunda alternativa suficientemente longa para a validação estrutural.",
      "(C) Terceira alternativa suficientemente longa para a validação estrutural.",
      "(D) Quarta alternativa suficientemente longa para a validação estrutural.",
      "(E) Alternativa correta. POLÍCIA CIVIL DO PARANÁ FGV CONHECIMENTO CNS201 – TIPO 2 – PÁGINA 11 Raciocínio Lógico-matemático"
    ].join("\n")
  }];
  const rows = parseExamPages(pages, documentHash);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].options.at(-1).text, "Alternativa correta.");
});

test("detecta palavras coladas e mantém compostos legítimos", () => {
  const extracted = "Oácidofosfórico(H3PO4)podeserobtido principalmente pormeio de dois processos industriais, sendo o processo úmido o mais utilizado no mundo. Ele consiste nareação darochafática (Ca3(PO4)2) moída com o ácido sulfúrico (H2SO4) concentrado. Como subproduto dessa reação exotérmica, forma-seo sulfato decálcio di-hidratado (CaSO4.2H2O) que, posteriormente, é separado por filtração.";
  const corrected = "O ácido fosfórico (H₃PO₄) pode ser obtido principalmente por meio de dois processos industriais, sendo o processo úmido o mais utilizado no mundo. Ele consiste na reação da rocha fosfática (Ca₃(PO₄)₂) moída com o ácido sulfúrico (H₂SO₄) concentrado. Como subproduto dessa reação exotérmica, forma-se o sulfato de cálcio di-hidratado (CaSO₄·2H₂O), que posteriormente é separado por filtração.";
  assert.equal(hasSuspiciousWordSpacing(extracted), true);
  assert.equal(hasSuspiciousWordSpacing(corrected), false);
  assert.ok(scoreTextSpacingQuality(corrected) > scoreTextSpacingQuality(extracted));
  const legitimateCompound = "A palavra Donaudampfschifffahrselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft aparece como exemplo de composto alemão em um texto corretamente espaçado.";
  assert.equal(hasSuspiciousWordSpacing(legitimateCompound), false);
});

test("não confunde termos técnicos e alternativas FGV densas com palavras concatenadas", () => {
  for (const term of ["compará", "particionamento", "multiprofissional", "microempreendedora"]) {
    assert.equal(findPortugueseDictionarySegmentation(term), null, term);
  }

  const denseButReadable = [
    "a capacitação e sensibilização de agentes públicos e a institucionalização de mecanismos adequados de gestão interministerial podem ser formas de transversalidade;",
    "a existência de conselhos, conferências e espaços de articulação com a sociedade civil torna desnecessário o diálogo intragovernamental.",
    "A concessão de incentivos fiscais pelo Poder Executivo depende de autorização dos entes federativos beneficiários do FPM, sob pena de inconstitucionalidade.",
    "A Defensoria Pública não tem autonomia orçamentária plena, sendo legítima a retenção de duodécimos suplementares pelo Executivo em razão da discricionariedade administrativa.",
    "os Serviços Residenciais Terapêuticos (SRT) foram criados para abrigar pessoas com deficiência intelectual em situação de rua, independentemente do histórico de institucionalização;",
    "tem a possibilidade de aderir ao sistema previdenciário como microempreendedora individual (MEI), devendo verter os recolhimentos previstos na legislação específica."
  ];
  for (const text of denseButReadable) assert.equal(hasSuspiciousWordSpacing(text), false, text);
});

test("rejeita questão com palavras coladas e registra o motivo", () => {
  const diagnostics = [];
  const pages = [{
    page: 14,
    text: [
      "QUESTÃO 17",
      "Oácidofosfórico(H3PO4)podeserobtido principalmente pormeio de dois processos industriais, sendo o processo úmido o mais utilizado no mundo.",
      "(A) Primeira alternativa com texto suficientemente extenso para a validação da questão.",
      "(B) Segunda alternativa com texto suficientemente extenso para a validação da questão.",
      "(C) Terceira alternativa com texto suficientemente extenso para a validação da questão.",
      "(D) Quarta alternativa com texto suficientemente extenso para a validação da questão."
    ].join("\n")
  }];
  const rows = parseExamPages(pages, documentHash, { diagnostics });
  assert.equal(rows.length, 0);
  const flagged = diagnostics.find(item => item.questionNumber === 17
    && item.rejectionReasons.includes("suspicious_word_spacing"));
  assert.ok(flagged);
  assert.equal(flagged.page, 14);
  assert.equal(flagged.repairCandidate.prompt.startsWith("Oácidofosfórico"), true);
  assert.deepEqual(flagged.repairCandidate.options.map(option => option.id), ["a", "b", "c", "d"]);
  assert.equal(flagged.repairCandidate.options.length, 4);
});

test("rejeita enunciado FGV com palavras concatenadas em trechos isolados", () => {
  const corrupted = "Durante o registro de ocorrência relativo à apresentação de um homem detido pela Polícia Militar, o custodiado relata que, após a detenção,permaneceudurantedoisdiassobaguardadospoliciais em uma casa em local ermo. Afirma que foi mantido encapuzado, privado do sono por estímulos sonoros repetidos, ameaçado de morte e submetido a simulações de execução para que confessasse determinado crime. O homem apresenta-semuito nervoso, com olheirasacentuadase roupas com forte odor de urina, mas não são observadas lesões corporais visíveis. Diante da alegação apresentada, a melhor conduta a ser adotada pelo Delegado é";
  const corrected = "Durante o registro de ocorrência relativo à apresentação de um homem detido pela Polícia Militar, o custodiado relata que, após a detenção, permaneceu durante dois dias sob a guarda dos policiais em uma casa em local ermo. Afirma que foi mantido encapuzado, privado do sono por estímulos sonoros repetidos, ameaçado de morte e submetido a simulações de execução para que confessasse determinado crime. O homem apresenta-se muito nervoso, com olheiras acentuadas e roupas com forte odor de urina, mas não são observadas lesões corporais visíveis. Diante da alegação apresentada, a melhor conduta a ser adotada pelo Delegado é";
  assert.equal(hasSuspiciousWordSpacing(corrupted), true);
  assert.equal(hasSuspiciousWordSpacing(corrected), false);
});

test("detecta ausência de espaço imediatamente depois de pontuação", () => {
  assert.equal(hasMissingSpacesAfterPunctuation("A situação,permaneceu sem alteração."), true);
  assert.equal(hasMissingSpacesAfterPunctuation("O relatório foi concluído. O delegado foi avisado."), false);
  assert.equal(hasMissingSpacesAfterPunctuation("Consulte https://exemplo.com/pagina, por favor."), false);
});

test("usa o dicionário pt-BR para identificar possíveis junções e preservar palavras legítimas", () => {
  const fused = "Durante a detenção,permaneceudurantedoissobaguardadospoliciais em local ermo. O homem apresenta-semuito nervoso, com olheirasacentuadase roupas.";
  const corrected = "Durante a detenção, permaneceu durante dois dias sob a guarda dos policiais em local ermo. O homem apresenta-se muito nervoso, com olheiras acentuadas e roupas.";
  assert.ok(findPortugueseDictionarySegmentation("permaneceudurantedoissobaguardadospoliciais"));
  assert.ok(findPortugueseDictionarySegmentation("filosofiadepolícia"));
  assert.ok(findPortugueseDictionarySegmentation("eventoadverso"));
  assert.ok(findPortugueseDictionarySegmentation("Cincocandidatos"));
  assert.ok(findPortugueseDictionarySegmentation("asexpressões"));
  assert.ok(findPortugueseDictionarySegmentation("olheirasacentuadase"));
  assert.deepEqual(findPortugueseDictionarySegmentation("semuito"), ["se", "muito"]);
  assert.equal(hasSuspiciousWordSpacing(fused), true);
  assert.equal(hasSuspiciousWordSpacing(corrected), false);
  assert.equal(findPortugueseDictionarySegmentation("Donaudampfschifffahrselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft"), null);

  for (const legitimateWord of [
    "examinadora", "examinadoras", "administradora", "administradoras", "professora", "professoras",
    "criativa", "bondosa", "técnica", "bancária", "brasileira", "concomitantemente", "suficientemente", "longitudinalidade"
  ]) {
    assert.equal(
      findPortugueseDictionarySegmentation(legitimateWord),
      null,
      `A palavra legítima "${legitimateWord}" não deve ser dividida.`
    );
  }
  assert.equal(
    hasSuspiciousWordSpacing("A banca examinadora e a equipe administradora revisaram cuidadosamente a questão jurídica e consideraram a análise suficientemente clara para publicação oficial."),
    false
  );
  for (const legitimateWord of [
    "obrigatória", "Europeia", "Curitiba", "Sorocaba", "Service",
    "retrocompatibilidade", "multiversão", "autoidentificação", "odontolegal",
    "detalhadamente", "verdadeiras", "prestadores", "pensadores", "esquisita",
    "oposta", "longitudinalidade", "Quiritariedade", "Europeu"
  ]) {
    assert.equal(
      findPortugueseDictionarySegmentation(legitimateWord),
      null,
      `A palavra/termo legítimo "${legitimateWord}" não deve ser dividido.`
    );
  }
  assert.ok(findPortugueseDictionarySegmentation("foiadiada"));
  assert.deepEqual(findPortugueseDictionarySegmentation("semuito"), ["se", "muito"]);
  assert.ok(findPortugueseDictionarySegmentation("Nadata"));
  assert.equal(hasSuspiciousWordSpacing("A operação foi adiada. A equipe confirmou a decisão."), false);

});

test("OCR não substitui texto nativo quando perde questões já identificadas", () => {
  const nativeText = [
    "6",
    "Enunciado completo da questão seis para avaliar políticas públicas.",
    "(A) Primeira alternativa da questão seis.",
    "(B) Segunda alternativa da questão seis.",
    "(C) Terceira alternativa da questão seis.",
    "(D) Quarta alternativa da questão seis.",
    "(E) Quinta alternativa da questão seis.",
    "7",
    "Enunciado completo da questão sete para avaliar políticas públicas.",
    "(A) Primeira alternativa da questão sete.",
    "(B) Segunda alternativa da questão sete.",
    "(C) Terceira alternativa da questão sete.",
    "(D) Quarta alternativa da questão sete.",
    "(E) Quinta alternativa da questão sete."
  ].join("\n");
  const nativePage = { page: 5, text: nativeText };
  const ocrWithoutMarkers = nativeText
    .replace(/^6\s*$/m, "")
    .replace(/^7\s*$/m, "");

  assert.equal(ocrPreservesQuestionStructure(nativePage, nativeText), true);
  assert.equal(ocrPreservesQuestionStructure(nativePage, ocrWithoutMarkers), false);
  assert.equal(ocrPreservesQuestionStructure(nativePage, nativeText.replace(/^7$/m, "8")), false);
});

test("reconhece questões FGV quando o enunciado contém enumerações numéricas", () => {
  const pages = [{
    page: 4,
    text: [
      "13",
      "Considere os elementos essenciais à responsabilização de agentes públicos.",
      "1. Identificação do responsável",
      "2. Conduta",
      "3. Nexo de causalidade",
      "Assinale a alternativa correta.",
      "(A) Primeira alternativa com conteúdo completo para validação.",
      "(B) Segunda alternativa com conteúdo completo para validação.",
      "(C) Terceira alternativa com conteúdo completo para validação.",
      "(D) Quarta alternativa com conteúdo completo para validação.",
      "(E) Quinta alternativa com conteúdo completo para validação.",
      "47",
      "Leia o trecho a seguir e considere a situação apresentada.",
      "1. Primeiro elemento da lista de auditoria.",
      "2. Segundo elemento da lista de auditoria.",
      "3. Terceiro elemento da lista de auditoria.",
      "4. Quarto elemento da lista de auditoria.",
      "Assinale a alternativa correta.",
      "(A) Primeira alternativa da questão quarenta e sete.",
      "(B) Segunda alternativa da questão quarenta e sete.",
      "(C) Terceira alternativa da questão quarenta e sete.",
      "(D) Quarta alternativa da questão quarenta e sete.",
      "(E) Quinta alternativa da questão quarenta e sete.",
      "60",
      "Leia o trecho a seguir e analise as afirmativas.",
      "1) A primeira afirmação descrita no trecho.",
      "2) A segunda afirmação descrita no trecho.",
      "I. Primeira afirmativa do item.",
      "II. Segunda afirmativa do item.",
      "III. Terceira afirmativa do item.",
      "Está correto o que se afirma em:",
      "(A) I, apenas.",
      "(B) II, apenas.",
      "(C) I e II, apenas.",
      "(D) II e III, apenas.",
      "(E) I, II e III."
    ].join("\n")
  }];
  const diagnostics = [];
  const questions = parseExamPages(pages, documentHash, { diagnostics });
  assert.deepEqual(questions.map(item => item.source_question_number), [13, 47, 60]);
  assert.deepEqual(
    diagnostics.filter(item => [13, 47, 60].includes(item.questionNumber) && item.rejectionReasons?.includes("no_following_option_sequence")),
    []
  );
});

test("ignora seção discursiva e não confunde subitens (a)-(d) com alternativas", () => {
  const pages = [
    {
      page: 1,
      text: [
        "1",
        "Enunciado objetivo suficientemente longo para validar a questão e seu contexto jurídico.",
        "(A) Primeira alternativa objetiva com conteúdo suficiente para avaliação.",
        "(B) Segunda alternativa objetiva com conteúdo suficiente para avaliação.",
        "(C) Terceira alternativa objetiva com conteúdo suficiente para avaliação.",
        "(D) Quarta alternativa objetiva com conteúdo suficiente para avaliação.",
        "(E) Quinta alternativa objetiva com conteúdo suficiente para avaliação."
      ].join("\n")
    },
    {
      page: 2,
      text: [
        "Questão Discursiva (Contas Públicas)",
        "1",
        "Uma sociedade empresária deve indicar e explicar os fluxos de caixa das atividades.",
        "(a) O fluxo de caixa gerado ou consumido pela atividade operacional.",
        "(b) O fluxo de caixa gerado ou consumido pela atividade de investimento.",
        "(c) O fluxo de caixa gerado ou consumido pela atividade de financiamento.",
        "(d) A informação a evidenciar caso seja usado o método direto."
      ].join("\n")
    }
  ];

  const rows = parseExamPages(pages, documentHash, {
    questionFormat: "multiple_choice",
    allowNumberedMultipleChoice: true,
    allowBareOptions: false
  });

  assert.equal(rows.length, 1);
  assert.deepEqual(rows.map(row => row.source_question_number), [1]);
  assert.equal(rows[0].source_page, 1);
});

test("interpreta confiança do OCR e reconstrói linhas a partir do TSV do Tesseract", () => {
  const tsv = [
    "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
    "5\t1\t1\t1\t1\t1\t10\t10\t20\t10\t96.50\tO",
    "5\t1\t1\t1\t1\t2\t35\t10\t20\t10\t94.50\tácido",
    "5\t1\t1\t1\t1\t3\t60\t10\t20\t10\t92.00\tfosfórico",
    "5\t1\t1\t1\t2\t1\t10\t30\t20\t10\t98.00\tPode"
  ].join("\n");
  const parsed = parseTesseractTsv(tsv);
  assert.equal(parsed.text, "O ácido fosfórico\nPode");
  assert.equal(parsed.words, 4);
  assert.equal(parsed.meanConfidence, 95.25);
});

test("reconstrói colunas de OCR com base em coordenadas e mantém ordem por coluna", () => {
  const lines = [
    [{text:"25",left:10,top:10,width:20,height:10},{text:"Texto",left:45,top:10,width:35,height:10},{text:"continua",left:90,top:10,width:45,height:10},{text:"28",left:350,top:10,width:20,height:10},{text:"Direita",left:385,top:10,width:45,height:10}],
    [{text:"26",left:10,top:30,width:20,height:10},{text:"Mais",left:45,top:30,width:30,height:10},{text:"conteúdo",left:90,top:30,width:55,height:10},{text:"29",left:350,top:30,width:20,height:10},{text:"Outra",left:385,top:30,width:40,height:10}],
    [{text:"27",left:10,top:50,width:20,height:10},{text:"Última",left:45,top:50,width:40,height:10},{text:"linha",left:90,top:50,width:30,height:10},{text:"30",left:350,top:50,width:20,height:10},{text:"Coluna",left:385,top:50,width:45,height:10}]
  ];
  const reconstructed = reconstructTesseractColumns(lines, 430);
  assert.equal(reconstructed.split, true);
  assert.match(reconstructed.text, /^25 Texto continua[\s\S]*27 Última linha\n\n28 Direita[\s\S]*30 Coluna$/);
  assert.ok(reconstructed.boundary > 150 && reconstructed.boundary < 300);
});

test("preserva fórmulas químicas com índices inferiores e ponto de hidratação", () => {
  assert.equal(
    formatChemicalFormulaText("H3PO4 + Ca3(PO4)2 + CaSO4.2H2O"),
    "H₃PO₄ + Ca₃(PO₄)₂ + CaSO₄·2H₂O"
  );
});

test("normaliza acentos, caixa e espaços para fingerprint estável", () => {
  assert.equal(normalizeQuestionText("  Ação   Pública! "), "acao publica");
});

test("extrai itens objetivos e preserva página/número sem inventar gabarito", () => {
  const rows = parseExamPages(samplePages, documentHash);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].source_page, 3);
  assert.equal(rows[0].source_question_number, 1);
  assert.equal(rows[0].options.length, 4);
  assert.equal(rows[0].options[0].id, "a");
  assert.equal(rows[0].suggested_answer, null);
  assert.match(rows[0].fingerprint, /^[0-9a-f]{64}$/);
  assert.equal(rows[1].source_question_number, 2);
  assert.equal(rows[1].options.length, 2);
});


test("FGV não confunde artigo A no início do enunciado com alternativa", () => {
  const pages = [{
    page: 6,
    text: [
      "7",
      "A Polícia Civil do Paraná atende crianças e adolescentes vítimas de crimes.",
      "O objetivo é que as vítimas sejam atendidas com profissionalismo e cuidado.",
      "(A) Primeira alternativa com conteúdo suficientemente extenso para validação.",
      "(B) Segunda alternativa com conteúdo suficientemente extenso para validação.",
      "(C) Terceira alternativa com conteúdo suficientemente extenso para validação.",
      "(D) Quarta alternativa com conteúdo suficientemente extenso para validação.",
      "(E) Quinta alternativa com conteúdo suficientemente extenso para validação."
    ].join("\n")
  }];
  const rows = parseExamPages(pages, documentHash, {
    allowNumberedMultipleChoice: false,
    allowBareOptions: false
  });
  assert.equal(rows.length, 1);
  assert.match(rows[0].prompt, /^A Polícia Civil do Paraná/);
  assert.deepEqual(rows[0].options.map(option => option.id), ["a", "b", "c", "d", "e"]);
});

test("FGV reconhece questões com marcador numérico e opções, sem quebrar numeração interna", () => {
  const pages = [{
    page: 8,
    text: [
      "12. Leia o enunciado e assinale a alternativa correta sobre a situação apresentada.",
      "21. A referência numérica interna faz parte do texto do enunciado e não inicia outra questão.",
      "A) Primeira alternativa com conteúdo suficientemente extenso para validação.",
      "B) Segunda alternativa com conteúdo suficientemente extenso para validação.",
      "C) Terceira alternativa com conteúdo suficientemente extenso para validação.",
      "D) Quarta alternativa com conteúdo suficientemente extenso para validação.",
      "E) Quinta alternativa com conteúdo suficientemente extenso para validação.",
      "13. Considere a segunda situação e assinale a resposta que descreve corretamente o procedimento.",
      "A) Primeira alternativa com conteúdo suficientemente extenso para validação.",
      "B) Segunda alternativa com conteúdo suficientemente extenso para validação.",
      "C) Terceira alternativa com conteúdo suficientemente extenso para validação.",
      "D) Quarta alternativa com conteúdo suficientemente extenso para validação.",
      "E) Quinta alternativa com conteúdo suficientemente extenso para validação."
    ].join("\n")
  }];
  const rows = parseExamPages(pages, documentHash, {
    allowNumberedMultipleChoice: true,
    allowBareOptions: false
  });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(row => row.source_question_number), [12, 13]);
  assert.match(rows[0].prompt, /21\. A referência numérica interna/);
  assert.deepEqual(rows[0].options.map(option => option.id), ["a", "b", "c", "d", "e"]);
});

test("FGV ignora numeração interna no formato número-ponto-texto", () => {
  const pages = [{
    page: 3,
    text: [
      "1",
      "Leia a descrição e assinale a alternativa que interpreta corretamente as informações apresentadas no texto.",
      "21. O número vinte e um aparece como referência interna no enunciado.",
      "A) Primeira alternativa com conteúdo textual suficientemente extenso.",
      "B) Segunda alternativa com conteúdo textual suficientemente extenso.",
      "C) Terceira alternativa com conteúdo textual suficientemente extenso.",
      "D) Quarta alternativa com conteúdo textual suficientemente extenso.",
      "2",
      "Analise o segundo enunciado e assinale a alternativa que apresenta a conclusão adequada.",
      "A) Primeira alternativa com conteúdo textual suficientemente extenso.",
      "B) Segunda alternativa com conteúdo textual suficientemente extenso.",
      "C) Terceira alternativa com conteúdo textual suficientemente extenso.",
      "D) Quarta alternativa com conteúdo textual suficientemente extenso."
    ].join("\n")
  }];
  const rows = parseExamPages(pages, documentHash, { allowNumberedMultipleChoice: false });
  assert.deepEqual(rows.map(row => row.source_question_number), [1, 2]);
});

test("registra o motivo estrutural de uma questão rejeitada", () => {
  const diagnostics = [];
  const rows = parseExamPages([{
    page: 8,
    text: [
      "7",
      "Curto.",
      "A) Primeira alternativa suficientemente identificável.",
      "B) Segunda alternativa suficientemente identificável.",
      "C) Terceira alternativa suficientemente identificável."
    ].join("\n")
  }], documentHash, { allowNumberedMultipleChoice: false, diagnostics });
  assert.equal(rows.length, 0);
  assert.ok(diagnostics.some(item =>
    item.questionNumber === 7 && item.rejectionReasons.includes("prompt_too_short")
  ));
});

test("não marca um trecho textual incluído no enunciado como dependência visual", () => {
  const rows = parseExamPages([{
    page: 10,
    text: [
      "QUESTÃO 22",
      "Leia o texto a seguir: A segurança pública exige integração entre instituições e transparência na atuação estatal.",
      "O texto destaca a importância da cooperação e da prevenção para a proteção da sociedade.",
      "(A) A integração institucional contribui para a prevenção e a proteção social.",
      "(B) A atuação isolada substitui a cooperação entre as instituições públicas.",
      "(C) A transparência impede a prestação de serviços de segurança pública.",
      "(D) A prevenção dispensa o planejamento das políticas públicas."
    ].join("\n")
  }], documentHash);
  assert.equal(rows.length, 1);
  assert.doesNotMatch(rows[0].review_notes, /dependência de imagem|dependência visual/i);
});

test("reconhece questões FGV com o número isolado antes do enunciado", () => {
  const pages = [{
    page: 3,
    text: [
      "3",
      "CNS201 - AGENTE DE POLÍCIA JUDICIÁRIA – TARDE TIPO 1 – PÁGINA 4",
      "1",
      "Leia o texto a seguir e assinale a alternativa que apresenta a interpretação correta do trecho.",
      "A) Primeira alternativa com conteúdo textual suficientemente extenso.",
      "B) Segunda alternativa com conteúdo textual suficientemente extenso.",
      "C) Terceira alternativa com conteúdo textual suficientemente extenso.",
      "D) Quarta alternativa com conteúdo textual suficientemente extenso.",
      "E) Quinta alternativa com conteúdo textual suficientemente extenso.",
      "2",
      "Observe a seguir o cartaz de campanha e assinale a alternativa correta sobre os componentes verbais e visuais.",
      "A) Primeira alternativa com conteúdo textual suficientemente extenso.",
      "B) Segunda alternativa com conteúdo textual suficientemente extenso.",
      "C) Terceira alternativa com conteúdo textual suficientemente extenso.",
      "D) Quarta alternativa com conteúdo textual suficientemente extenso.",
      "E) Quinta alternativa com conteúdo textual suficientemente extenso."
    ].join("\n")
  }];
  const rows = parseExamPages(pages, documentHash);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(row => row.source_question_number), [1, 2]);
  assert.equal(rows[0].options.length, 5);
  assert.match(rows[1].review_notes, /dependência de imagem/);
});

test("reconhece questão FGV com enunciado longo antes das alternativas", () => {
  const longPrompt = Array.from({ length: 70 }, (_, index) =>
    "Trecho de enunciado longo número " + (index + 1) + " com conteúdo textual da questão."
  );
  const pages = [{
    page: 21,
    text: [
      "66",
      ...longPrompt,
      "(A) Primeira alternativa com conteúdo suficientemente extenso.",
      "(B) Segunda alternativa com conteúdo suficientemente extenso.",
      "(C) Terceira alternativa com conteúdo suficientemente extenso.",
      "(D) Quarta alternativa com conteúdo suficientemente extenso.",
      "(E) Quinta alternativa com conteúdo suficientemente extenso."
    ].join("\n")
  }];
  const rows = parseExamPages(pages, documentHash);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source_question_number, 66);
  assert.equal(rows[0].options.length, 5);
});

test("reconhece opções Cebraspe com letra separada por espaço e aspas tipográficas", () => {
  const pages = [{
    page: 1,
    text: [
      "QUESTÃO 1",
      "Assinale a opção correspondente à frase do texto que representa a síntese de suas ideias.",
      "A “O conceito de verdade tem sido abordado e compreendido de diferentes formas por diversos pensadores.”",
      "B “Os filósofos gregos começaram a buscar a verdade em relação ou oposição à falsidade.”",
      "C “Assim, um elemento necessário à verdade era a visão inteligível.”",
      "D “A formulação do problema do critério de verdade ocupou os adeptos da gnosiologia.”"
    ].join("\n")
  }];
  const rows = parseExamPages(pages, documentHash);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].options.map(option => option.id), ["a", "b", "c", "d"]);
  assert.match(rows[0].options[0].text, /^“O conceito de verdade/);
});



test("extrai itens Cebraspe ITEM n como Certo/Errado sem inferir resposta", () => {
  const pages = [{
    page: 2,
    text: [
      "ITEM 1",
      "NO QUE SE REFERE AOS FUNDAMENTOS DA ATENÇÃO PRIMÁRIA À SAÚDE, JULGUE O ITEM A SEGUIR.",
      "Na APS, longitudinalidade se refere ao vínculo e ao acompanhamento ao longo do tempo.",
      "ITEM 2",
      "A RESPEITO DA POLÍTICA NACIONAL DE ATENÇÃO BÁSICA, JULGUE O SEGUINTE ITEM.",
      "A equipe de atenção básica deve atender aos princípios e às diretrizes propostas para a atenção básica.",
      "ITEM 3",
      "GABARITO: CERTO",
      "A respeito do acolhimento no sistema de saúde, julgue o próximo item.",
      "O acolhimento implica escuta qualificada e responsabilização pelo sofrimento ou necessidade de saúde do usuário."
    ].join("\n")
  }];
  const rows = parseExamPages(pages, documentHash, { questionFormat: "true_false" });
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0].options, [{ id: "c", text: "Certo" }, { id: "e", text: "Errado" }]);
  assert.equal(rows[0].suggested_answer, null);
  assert.match(rows[0].prompt, /NO QUE SE REFERE AOS FUNDAMENTOS/);
  assert.match(rows[0].prompt, /Na APS, longitudinalidade/);
  assert.equal(rows[1].source_question_number, 2);
  assert.match(rows[1].prompt, /A RESPEITO DA POLÍTICA NACIONAL/);
  assert.match(rows[1].prompt, /A equipe de atenção básica/);
  assert.equal(rows[2].source_question_number, 3);
  assert.match(rows[2].prompt, /A respeito do acolhimento/);
  assert.match(rows[2].prompt, /O acolhimento implica escuta qualificada/);
  assert.doesNotMatch(rows[2].prompt, /GABARITO/i);
});

test("manifesto preserva o formato certo/errado para a fila administrativa", () => {
  const questions = parseExamPages([{
    page: 1,
    text: [
      "ITEM 7",
      "JULGUE O ITEM A SEGUIR CONSIDERANDO OS PRINCÍPIOS DA ADMINISTRAÇÃO PÚBLICA.",
      "A administração pública deve obedecer aos princípios expressos no texto constitucional."
    ].join("\n")
  }], documentHash, { questionFormat: "true_false" });
  const manifest = buildImportManifest({ ...metadata, question_format: "true_false" }, documentHash, questions);
  assert.equal(manifest.metadata.question_format, "true_false");
  assert.equal(manifest.imports[0].question_format, "true_false");
  assert.deepEqual(manifest.imports[0].options.map(option => option.id), ["c", "e"]);
});




test("não confunde enunciado iniciado por 'A respeito' com alternativa A", () => {
  const pages = [{
    page: 4,
    text: [
      "QUESTÃO 10",
      "A respeito da regência verbal, analise as afirmações e assinale a opção correta.",
      "I O primeiro enunciado descreve uma situação hipotética.",
      "II O segundo enunciado apresenta uma consequência possível.",
      "III O terceiro enunciado delimita o contexto de aplicação.",
      "Assinale a opção correta.",
      "A Apenas a afirmação I está correta.",
      "B Apenas a afirmação II está correta.",
      "C Apenas as afirmações I e III estão corretas.",
      "D Todas as afirmações estão corretas."
    ].join("\n")
  }];
  const rows = parseExamPages(pages, documentHash);
  assert.equal(rows.length, 1);
  assert.match(rows[0].prompt, /^A respeito da regência verbal/);
  assert.deepEqual(rows[0].options.map(option => option.id), ["a", "b", "c", "d"]);
  assert.match(rows[0].options[0].text, /^Apenas a afirmação I/);
});



test("parse o layout Cebraspe ANS com numeração simples e separa comandos entre blocos", () => {
  const pages = [{
    page: 1,
    text: [
      "A respeito da evolução dos sistemas de saúde no Brasil, julgue os itens a seguir.",
      "1 A Conferência da Organização Mundial da Saúde de Alma Ata, de 1978, é reconhecida como marco conceitual internacional importante para a definição de um modelo de atenção assistencial de saúde.",
      "2 Visto que o sistema de saúde brasileiro se desenvolveu ao longo do século XX com grande estímulo a entidades privadas, a implantação do SUS ocorreu concomitantemente com a forte presença daqueles prestadores.",
      "3 A criação do SUS e a universalização da cobertura de saúde resultaram em imediata e importante melhoria dos serviços.",
      "4 Dados de 2024 demonstram que há predominância, no Brasil, de planos de assistência médica hospitalar e ambulatorial por meio de contrato coletivo.",
      "Acerca da regulação econômica, pelo Estado, das operadoras de planos privados de assistência à saúde, julgue os itens que se seguem.",
      "5 Do ponto de vista histórico, o Plano Diretor da Reforma do Aparelho do Estado, de 1995, implantou as desestatizações de diversos setores.",
      "6 Caso a rede hospitalar do SUS em determinado município se encontre sem vagas para a realização de hemodiálise, esse município poderá realizar convênio com instituição privada."
    ].join("\n")
  }];
  const rows = parseExamPages(pages, documentHash, { questionFormat: "true_false" });
  assert.equal(rows.length, 6);
  assert.deepEqual(rows[0].options, [{ id: "c", text: "Certo" }, { id: "e", text: "Errado" }]);
  assert.equal(rows[0].suggested_answer, null);
  assert.match(rows[0].prompt, /^A respeito da evolução/);
  assert.doesNotMatch(rows[3].prompt, /Acerca da regulação econômica/);
  assert.match(rows[4].prompt, /^Acerca da regulação econômica/);
  assert.equal(rows[5].source_question_number, 6);
});



test("não usa espaços simples entre palavras como divisor de colunas", () => {
  const text = [
    "37 Uma questão sobre o regime jurídico dos servidores públicos.",
    "O enunciado continua com palavras comuns e espaços simples na frase.",
    "(A) A primeira alternativa contém texto suficiente para ser validada.",
    "(B) A segunda alternativa contém texto suficiente para ser validada."
  ].join("\n");
  const result = splitPdfColumns(text);
  assert.equal(result.split, false);
  assert.equal(result.text, text);
});

test("separa colunas de texto extraído com layout e mantém ordem das questões", () => {
  const layout = [
    "A respeito da evolução dos sistemas de saúde, julgue os itens.          Em relação à regulação econômica, julgue os itens.",
    "1 A primeira afirmação trata do sistema de saúde brasileiro.            9 A nona afirmação trata da regulação econômica.",
    "2 A segunda afirmação descreve o desenvolvimento do SUS.                10 A décima afirmação trata de planos de saúde.",
    "3 A terceira afirmação descreve a cobertura assistencial.                11 A décima primeira afirmação trata das operadoras.",
    "4 A quarta afirmação descreve a rede hospitalar pública.                  12 A décima segunda afirmação trata da fiscalização."
  ].join("\n");
  const separated = splitPdfColumns(layout, "true_false");
  assert.equal(separated.split, true);
  const rows = parseExamPages([{ page: 1, text: separated.text }], documentHash, { questionFormat: "true_false" });
  assert.deepEqual(rows.map(item => item.source_question_number), [1, 2, 3, 4, 9, 10, 11, 12]);
  assert.doesNotMatch(rows[3].prompt, /nona afirmação/);
  assert.match(rows[4].prompt, /nona afirmação/);
});




test("detecta colunas quando o espaçamento varia entre uma e várias posições", () => {
  const left = [
    "37",
    "Roberto é analista de TI em órgão federal.",
    "Possui credenciais válidas para acessar dados.",
    "Extraiu propostas sigilosas e vendeu a terceiros.",
    "Considerando o crime de invasão, escolha.",
    "(A) Roberto responde pela forma qualificada.",
    "(B) A conduta depende de instalação de malware.",
    "(C) Houve causa de aumento de pena.",
    "(D) Aplica-se a lei penal indicada.",
    "(E) A conduta não configura o crime."
  ];
  const right = [
    "38",
    "Nos termos do Marco Civil da Internet,",
    "analise os deveres de retenção de dados.",
    "Considere provedores de conexão e aplicação.",
    "Assinale a afirmativa correta.",
    "(A) O provedor guarda registros por seis meses.",
    "(B) O provedor guarda histórico por um ano.",
    "(C) Aplicações não podem guardar registros.",
    "(D) Aplicações guardam registros por seis meses.",
    "(E) As regras e prazos são diferentes."
  ];
  const layout = left.map((line, index) => {
    const gap = index % 3 === 0 ? " " : index % 3 === 1 ? "   " : "  ";
    return line.padEnd(70, " ") + gap + right[index];
  }).join("\n");
  const separated = splitPdfColumns(layout, "multiple_choice", { allowBareOptions: false });
  assert.equal(separated.split, true, JSON.stringify({
    reason: separated.columnSplitReason,
    votes: separated.columnGapVotes,
    boundary: separated.columnBoundary,
    rows: separated.columnSplitRows,
    leftHasItems: separated.leftHasItems,
    rightHasItems: separated.rightHasItems,
    leftOptionCount: separated.leftOptionCount,
    rightOptionCount: separated.rightOptionCount
  }));
  const rows = parseExamPages([{ page: 9, text: separated.text }], documentHash);
  assert.deepEqual(rows.map(row => row.source_question_number), [37, 38]);
  assert.deepEqual(rows.map(row => row.options.map(option => option.id)), [
    ["a", "b", "c", "d", "e"],
    ["a", "b", "c", "d", "e"]
  ]);
});

test("separa colunas FGV com somente três linhas de alinhamento entre os blocos", () => {
  const left = [
    "37. A primeira questão ocupa a coluna esquerda do caderno.",
    "(A) A alternativa A da coluna esquerda possui texto suficiente.",
    "(B) A alternativa B da coluna esquerda também possui texto."
  ];
  const right = [
    "38. A segunda questão ocupa a coluna direita do caderno.",
    "(A) A alternativa A da coluna direita possui texto suficiente.",
    "(B) A alternativa B da coluna direita também possui texto."
  ];
  const layout = left.map((line, index) => line.padEnd(68, " ") + "  " + right[index]).join("\n");
  const separated = splitPdfColumns(layout);
  assert.equal(separated.split, true);
  assert.match(separated.text, /37\. A primeira questão/);
  assert.match(separated.text, /38\. A segunda questão/);
});



test("separa linhas com marcador curto e vão direito deslocado até oito colunas", () => {
  const aligned = [
    "Cabeçalho esquerdo".padEnd(70, " ") + "  Cabeçalho direito",
    "25".padEnd(70, " ") + "  28",
    "Enunciado da questão vinte e cinco ocupa a coluna esquerda.".padEnd(70, " ") + "  Enunciado da questão vinte e oito ocupa a direita.",
    "Continuação do enunciado esquerdo com dados relevantes.".padEnd(70, " ") + "  Continuação do enunciado direito com dados relevantes."
  ];
  const leftOptions = [
    "(A) Primeira alternativa da questão vinte e cinco.",
    "(B) Segunda alternativa da questão vinte e cinco.",
    "(C) Terceira alternativa da questão vinte e cinco.",
    "(D) Quarta alternativa da questão vinte e cinco.",
    "(E) Quinta alternativa da questão vinte e cinco."
  ];
  const secondQuestion = [
    "26",
    "Enunciado da questão vinte e seis com conteúdo suficientemente longo.",
    "(A) Primeira alternativa da questão vinte e seis.",
    "(B) Segunda alternativa da questão vinte e seis.",
    "(C) Terceira alternativa da questão vinte e seis.",
    "(D) Quarta alternativa da questão vinte e seis.",
    "(E) Quinta alternativa da questão vinte e seis."
  ];
  aligned.push(...leftOptions);
  aligned.push("26" + " ".repeat(73) + "continuação exclusiva da coluna direita após o marcador curto");
  aligned.push(...secondQuestion.slice(1));
  aligned.push(...[
    "(A) Primeira alternativa da questão vinte e oito.",
    "(B) Segunda alternativa da questão vinte e oito.",
    "(C) Terceira alternativa da questão vinte e oito.",
    "(D) Quarta alternativa da questão vinte e oito.",
    "(E) Quinta alternativa da questão vinte e oito."
  ].map(line => " ".repeat(80) + line));

  const separated = splitPdfColumns(aligned.join("\n"));
  assert.equal(separated.split, true, JSON.stringify(separated));
  assert.match(separated.text.split("\n\n")[0], /26\s*$/m);
  assert.ok(separated.text.includes("continuação exclusiva da coluna direita"));
  const rows = parseExamPages([{ page: 6, text: separated.text }], documentHash);
  assert.ok(rows.some(row => row.source_question_number === 26), JSON.stringify(rows.map(row => row.source_question_number)));
});

test("mantém alternativas de duas questões em colunas opostas quando o recuo da direita varia", () => {
  const leftAligned = [
    "25",
    "Considere a regra lógica e assinale a alternativa correta.",
    "A equipe avalia as proposições e seus efeitos no sistema.",
    "O enunciado continua com informações para a resolução.",
    "A conclusão deve considerar as condições apresentadas.",
    "Escolha a opção que representa corretamente a situação."
  ];
  const rightAligned = [
    "28",
    "Um sistema utiliza sensores e pode operar em manutenção.",
    "Considere as proposições definidas para o monitoramento.",
    "O sistema aciona alertas de acordo com a regra descrita.",
    "A expressão deve representar o comportamento esperado.",
    "Selecione a alternativa que descreve essa condição."
  ];
  const layout = leftAligned.map((line, index) =>
    line.padEnd(70, " ") + "  " + rightAligned[index]
  );
  const leftOptions = [
    "(A) Primeira alternativa da questão vinte e cinco.",
    "(B) Segunda alternativa da questão vinte e cinco.",
    "(C) Terceira alternativa da questão vinte e cinco.",
    "(D) Quarta alternativa da questão vinte e cinco.",
    "(E) Quinta alternativa da questão vinte e cinco."
  ];
  const rightOptions = [
    "(A) Primeira alternativa da questão vinte e oito.",
    "(B) Segunda alternativa da questão vinte e oito.",
    "(C) Terceira alternativa da questão vinte e oito.",
    "(D) Quarta alternativa da questão vinte e oito.",
    "(E) Quinta alternativa da questão vinte e oito."
  ];
  layout.push(...leftOptions);
  layout.push(...rightOptions.map(line => " ".repeat(80) + line));

  const separated = splitPdfColumns(layout.join("\n"));
  assert.equal(separated.split, true, JSON.stringify(separated));
  const diagnostics = [];
  const rows = parseExamPages([{ page: 6, text: separated.text }], documentHash, { diagnostics });
  assert.deepEqual(rows.map(row => row.source_question_number), [25, 28], JSON.stringify(diagnostics));
  assert.deepEqual(rows.map(row => row.options.map(option => option.id)), [
    ["a", "b", "c", "d", "e"],
    ["a", "b", "c", "d", "e"]
  ]);
});

test("separa colunas quando apenas uma coluna contém questões", () => {
  const left = [
    "An article explains public service management.",
    "It describes how information guides decisions.",
    "The passage compares strategy and daily work.",
    "It highlights responsibilities and objectives.",
    "The final paragraph summarizes the central point.",
    "It also addresses the use of shared resources.",
    "The text ends with an important observation."
  ];
  const right = [
    "13",
    "Based on the passage, select the correct statement.",
    "(A) The first statement follows from the information presented.",
    "(B) The second statement contradicts the central argument.",
    "(C) The passage does not provide enough information.",
    "(D) The third statement is clearly supported by the text.",
    "(E) All statements are necessarily incorrect."
  ];
  const layout = left.map((line, index) => line.padEnd(76, " ") + right[index]).join("\n");
  const separated = splitPdfColumns(layout);
  assert.equal(separated.split, true);
  const diagnostics = [];
  const rows = parseExamPages([{ page: 4, text: separated.text }], documentHash, { diagnostics });
  assert.deepEqual(rows.map(row => row.source_question_number), [13], JSON.stringify(diagnostics));
  assert.deepEqual(rows[0].options.map(option => option.id), ["a", "b", "c", "d", "e"]);
  assert.match(rows[0].prompt, /^Based on the passage/);
});
 
test("separa colunas FGV quando questões e texto de apoio não se sobrepõem verticalmente", () => {
  const questionColumn = [
    "25. Considere a regra apresentada e assinale a alternativa correta.",
    "(A) Primeira alternativa com conteúdo suficiente para validação.",
    "(B) Segunda alternativa com conteúdo suficiente para validação.",
    "(C) Terceira alternativa com conteúdo suficiente para validação.",
    "(D) Quarta alternativa com conteúdo suficiente para validação.",
    "(E) Quinta alternativa com conteúdo suficiente para validação."
  ];
  const passageColumn = [
    "Texto de apoio sobre a legislação aplicável ao caso concreto.",
    "O documento descreve as etapas administrativas e seus objetivos.",
    "A situação exige considerar as regras estabelecidas pela banca.",
    "O texto continua em parágrafos independentes na coluna direita.",
    "As informações servem de contexto para a questão apresentada.",
    "A leitura deve permanecer separada das alternativas da questão."
  ];
  const layout = [
    ...questionColumn,
    ...passageColumn.map(line => " ".repeat(76) + line)
  ].join("\n");

  const separated = splitPdfColumns(layout);
  assert.equal(separated.split, true, JSON.stringify(separated));
  const diagnostics = [];
  const rows = parseExamPages([{ page: 9, text: separated.text }], documentHash, { diagnostics });
  assert.deepEqual(rows.map(row => row.source_question_number), [25], JSON.stringify(diagnostics));
  assert.deepEqual(rows[0].options.map(option => option.id), ["a", "b", "c", "d", "e"]);
  assert.match(separated.text, /Texto de apoio sobre a legislação/);
});


test("não rejeita texto inglês corretamente espaçado nem deixa passar um bloco longo concatenado", () => {
  const english = "The action mentioned in \"skip the exclamation marks\" (6th paragraph) is semantically equivalent to";
  assert.equal(hasSuspiciousWordSpacing(english), false);
  for (const option of [
    "The first statement follows from the information presented.",
    "The second statement contradicts the central argument.",
    "The passage does not provide enough information.",
    "The third statement is clearly supported by the text.",
    "All statements are necessarily incorrect."
  ]) assert.equal(hasSuspiciousWordSpacing(option), false, option);
  const corrupted = "Theactionmentionedinthisparagraph and the answer options are joined without spaces in context.";
  assert.equal(hasSuspiciousWordSpacing(corrupted), true);
});

test("não confunde referências de lei com marcadores de questão e recupera os itens 36 e 62", () => {
  const pages = [{
    page: 8,
    text: [
      "36",
      "Uma universidade federal decidiu desenvolver um sistema de inscrição inteligente.",
      "O objetivo é que o candidato digite apenas o seu CPF e, a partir de uma integração",
      "de banco de dados, o sistema preencha automaticamente informações cadastrais básicas.",
      "Considerando as normativas de compartilhamento de dados na Administração Pública,",
      "a Lei nº 12.527/2011 e a Lei Geral de Proteção de Dados (Lei nº",
      "13.709/2018), assinale a opção que indica corretamente como a universidade deve proceder.",
      "(A) Deve formular um pedido via Serviço de Informações ao Cidadão com base na transparência passiva.",
      "(B) Está impedida de realizar essa integração automatizada, pois o cruzamento exige consentimento prévio.",
      "(C) Deve solicitar que o ente gestor publique a relação de CPFs, nomes e datas de nascimento.",
      "(D) Deve utilizar os mecanismos oficiais de interoperabilidade governamental para execução das competências legais.",
      "(E) Deve ser concedido, de forma ampla e irrestrita, o acesso ao banco de dados a todos os servidores.",
      "62",
      "Durante a execução de um contrato administrativo, ocorreu um sinistro previsto na matriz de riscos, que impediu a continuidade da execução contratual.",
      "Segundo a matriz de alocação de riscos, prevista na Lei nº 14.133/2021, essa situação corresponde à hipótese de",
      "(A) resolução do contrato.",
      "(B) prorrogação do prazo contratual.",
      "(C) contratação de seguro obrigatório.",
      "(D) alteração unilateral do contrato pela Administração Pública.",
      "(E) restabelecimento da equação econômico-financeira do contrato."
    ].join("\n")
  }];
  const rows = parseExamPages(pages, documentHash, {
    allowNumberedMultipleChoice: true,
    allowBareOptions: false
  });
  assert.deepEqual(rows.map(row => row.source_question_number), [36, 62]);
  assert.match(rows[0].prompt, /12\.527\/2011/);
  assert.match(rows[0].prompt, /13\.709\/2018/);
  assert.match(rows[1].prompt, /14\.133\/2021/);
  assert.deepEqual(rows[0].options.map(option => option.id), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(rows[1].options.map(option => option.id), ["a", "b", "c", "d", "e"]);
});

test("mantém itens Cebraspe numerados com ponto no formato Certo/Errado", () => {
  const pages = [{
    page: 6,
    text: [
      "1. A administração pública deve observar os princípios constitucionais expressos.",
      "2) A publicidade é princípio que admite exceções previstas no ordenamento jurídico."
    ].join("\n")
  }];
  const rows = parseExamPages(pages, documentHash, { questionFormat: "true_false" });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(row => row.source_question_number), [1, 2]);
  assert.ok(rows.every(row => row.options.map(option => option.id).join(",") === "c,e"));
});

test("deduplica questão repetida no mesmo PDF pelo fingerprint e número", () => {
  const duplicated = [
    samplePages[0],
    { page: 4, text: samplePages[0].text }
  ];
  const rows = parseExamPages(duplicated, documentHash);
  assert.equal(rows.length, 2);
});

test("manifesto aceita publicação oficial comprovada sem exigir licença individual", () => {
  const questions = parseExamPages(samplePages, documentHash);
  const manifest = buildImportManifest(metadata, documentHash, questions);
  assert.equal(manifest.metadata.rights_basis, "official_publication");
  assert.equal(manifest.metadata.license_proof_url, null);
  assert.equal(manifest.rights_review_status, "not_reviewed");
  assert.equal(manifest.publication_status, "pending_admin_review");
  assert.ok(manifest.imports.every((item) => item.status === "pending"));
});

test("recusa fundamento de ato oficial sem confirmação de publicação na fonte oficial", () => {
  assert.throws(() => buildImportManifest({
    ...metadata,
    official_release_verified: false
  }, documentHash, []), /official_release_verified=true/);
});

test("recusa URLs com HTTP, credenciais ou esquema inválido", () => {
  assert.throws(() => buildImportManifest({
    ...metadata,
    source_url: "http://www.cebraspe.org.br/prova"
  }, documentHash, []), /HTTPS/);
  assert.throws(() => buildImportManifest({
    ...metadata,
    exam_pdf_url: "https://user:password@cdn.cebraspe.org.br/prova.pdf"
  }, documentHash, []), /HTTPS/);
});

test("recusa URLs de agregadores e domínios fora da lista de fontes oficiais", () => {
  assert.throws(() => buildImportManifest({
    ...metadata,
    source_url: "https://www.pciconcursos.com.br/provas/"
  }, documentHash, []), /domínio oficial/);
});

test("exige hash SHA-256 válido no manifesto", () => {
  assert.throws(() => buildImportManifest(metadata, "bad-hash", []), /SHA-256|64/);
});


test("quarentena Q35: não aceita OCR com alternativas duplicadas ou fragmentadas", () => {
  const pages = [{
    page: 8,
    text: [
      "35. Questão de teste para detectar fragmentação de alternativas.",
      "(A) Texto íntegro da alternativa A com extensão suficiente.",
      "(B) Texto íntegro da alternativa B com extensão suficiente.",
      "(C) Texto íntegro da alternativa C com extensão suficiente.",
      "(D) Texto íntegro da alternativa D com extensão suficiente.",
      "(E) Texto íntegro da alternativa E com extensão suficiente.",
      "(A) Fragmento duplicado de outra região.",
      "(C) Fragmento duplicado de outra região.",
      "(E) Fragmento duplicado de outra região."
    ].join("\n")
  }];
  const diagnostics = [];
  const rows = parseExamPages(pages, documentHash, { diagnostics });
  assert.equal(rows.length, 0, "questão ambígua não pode ser importada");
  assert.ok(diagnostics.some(item => item.questionNumber === 35
    && item.rejectionReasons.includes("duplicate_option_ids")));
});

test("recuperação localizada Q36: aceita somente sequência completa A–E após reprocessamento", () => {
  const pages = [{
    page: 8,
    text: [
      "36. Enunciado recuperado por OCR alternativo, preservado para revisão.",
      "(A) Alternativa A com texto completo e verificável.",
      "(B) Alternativa B com texto completo e verificável.",
      "(C) Alternativa C com texto completo e verificável.",
      "(D) Alternativa D com texto completo e verificável.",
      "(E) Alternativa E com texto completo e verificável."
    ].join("\n")
  }];
  const rows = parseExamPages(pages, documentHash);
  assert.deepEqual(rows.map(item => item.source_question_number), [36]);
  assert.deepEqual(rows[0].options.map(item => item.id), ["a", "b", "c", "d", "e"]);
});

test("preserva candidato parcial quando a validação estrutural falha", () => {
  const diagnostics = [];
  const candidates = parseExamPages([{
    page: 8,
    text: [
      "QUESTÃO 28",
      "Analise a expressão lógica apresentada no enunciado e assinale a alternativa correta.",
      "(A) A primeira alternativa foi reconhecida pelo OCR."
    ].join("\n"),
    ocrUsed: true,
    ocrConfidence: 77,
    ocrFailed: true
  }], documentHash, { diagnostics, preserveRejectedCandidates: true });
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].source_question_number, 28);
  assert.equal(candidates[0].options.length, 1);
  assert.equal(candidates[0].extraction_status, "needs_review");
  assert.ok(candidates[0].extraction_flags.includes("option_count_out_of_range"));
  assert.ok(candidates[0].extraction_flags.includes("low_ocr_confidence"));
  assert.equal(diagnostics[0].accepted, false);
});

test("preserva marcador de questão mesmo quando o OCR não reconhece texto", () => {
  const candidates = parseExamPages([{
    page: 9,
    text: "QUESTÃO 29",
    ocrUsed: true,
    ocrConfidence: 12,
    ocrFailed: true
  }], documentHash, { preserveRejectedCandidates: true });
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].source_question_number, 29);
  assert.equal(candidates[0].prompt, "");
  assert.deepEqual(candidates[0].options, []);
  assert.equal(candidates[0].extraction_status, "needs_review");
  assert.ok(candidates[0].extraction_flags.includes("no_recognized_content"));
});

test("preserva candidato duplicado com sinalizador em vez de descartá-lo", () => {
  const text = [
    "QUESTÃO 30",
    "Enunciado suficientemente completo para identificar esta questão duplicada.",
    "(A) Primeira alternativa com conteúdo reconhecível.",
    "(B) Segunda alternativa com conteúdo reconhecível."
  ].join("\n");
  const candidates = parseExamPages([
    { page: 10, text },
    { page: 10, text }
  ], documentHash, { preserveRejectedCandidates: true });
  assert.equal(candidates.length, 2);
  assert.equal(candidates[1].extraction_status, "needs_review");
  assert.ok(candidates[1].extraction_flags.includes("duplicate_fingerprint"));
});


test("não incorpora títulos de seção à alternativa E quando a próxima questão começa logo depois", () => {
  const headings = [
    "Administração Pública",
    "Controle Externo",
    "Noções de Contabilidade Pública",
    "Direito Administrativo"
  ];
  const lines = [];
  for (let index = 0; index < headings.length; index += 1) {
    const number = index + 1;
    lines.push(
      String(number) + ". Enunciado completo da questão " + number + " para testar a fronteira entre alternativas e cabeçalhos de seção.",
      "(A) Primeira alternativa com conteúdo suficiente para validar a estrutura do item.",
      "(B) Segunda alternativa com conteúdo suficiente para validar a estrutura do item.",
      "(C) Terceira alternativa com conteúdo suficiente para validar a estrutura do item.",
      "(D) Quarta alternativa com conteúdo suficiente para validar a estrutura do item."
    );
    if (index < 3) lines.push("(E) Quinta alternativa com conteúdo suficiente para validar a estrutura do item.");
    lines.push(headings[index]);
  }
  lines.push(
    "5. Enunciado final completo da questão cinco para confirmar que o parser continua funcionando normalmente.",
    "(A) Primeira alternativa final com conteúdo suficiente para validar a estrutura do item.",
    "(B) Segunda alternativa final com conteúdo suficiente para validar a estrutura do item.",
    "(C) Terceira alternativa final com conteúdo suficiente para validar a estrutura do item.",
    "(D) Quarta alternativa final com conteúdo suficiente para validar a estrutura do item.",
    "(E) Quinta alternativa final com conteúdo suficiente para validar a estrutura do item."
  );

  const rows = parseExamPages([{ page: 1, text: lines.join("\n") }], documentHash);
  assert.equal(rows.length, 5);
  for (let index = 0; index < headings.length; index += 1) {
    assert.equal(rows[index].source_question_number, index + 1);
    const expectedLastOption = index < 3
      ? "Quinta alternativa com conteúdo suficiente para validar a estrutura do item."
      : "Quarta alternativa com conteúdo suficiente para validar a estrutura do item.";
    assert.equal(rows[index].options.at(-1).text, expectedLastOption);
    assert.equal(rows[index].options.some(option => option.text.includes(headings[index])), false);
  }
});


test("preserva alternativa curta quando o rótulo e o texto são reconhecidos em linhas separadas", () => {
  const pages = [{
    page: 2,
    text: [
      "1. Enunciado completo da questão para validar uma alternativa cujo rótulo está em linha separada.",
      "(A) Primeira alternativa com conteúdo suficiente para validar a estrutura do item.",
      "(B) Segunda alternativa com conteúdo suficiente para validar a estrutura do item.",
      "(C) Terceira alternativa com conteúdo suficiente para validar a estrutura do item.",
      "(D) Quarta alternativa com conteúdo suficiente para validar a estrutura do item.",
      "(E)",
      "Administração Pública",
      "2. Enunciado completo da questão seguinte para confirmar a fronteira entre os itens.",
      "(A) Primeira alternativa seguinte com conteúdo suficiente para validar a estrutura do item.",
      "(B) Segunda alternativa seguinte com conteúdo suficiente para validar a estrutura do item.",
      "(C) Terceira alternativa seguinte com conteúdo suficiente para validar a estrutura do item.",
      "(D) Quarta alternativa seguinte com conteúdo suficiente para validar a estrutura do item.",
      "(E) Quinta alternativa seguinte com conteúdo suficiente para validar a estrutura do item."
    ].join("\n")
  }];
  const rows = parseExamPages(pages, documentHash);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].options.at(-1).text, "Administração Pública");
});


test("separa título de seção e número da próxima questão quando o OCR os mescla na mesma linha", () => {
  const lines = [
    "1. Enunciado completo da questão 1 para testar a separação do título de seção.",
    "(A) Primeira alternativa da questão um com conteúdo suficiente.",
    "(B) Segunda alternativa da questão um com conteúdo suficiente.",
    "(C) Terceira alternativa da questão um com conteúdo suficiente.",
    "(D) Quarta alternativa da questão um com conteúdo suficiente.",
    "(E) Quinta alternativa da questão um com conteúdo suficiente.",
    "Legislação Acerca de Segurança da Informação e Proteção de Dados 2 Enunciado completo da questão 2 que começa após o título da seção.",
    "(A) Primeira alternativa da questão dois com conteúdo suficiente.",
    "(B) Segunda alternativa da questão dois com conteúdo suficiente.",
    "(C) Terceira alternativa da questão dois com conteúdo suficiente.",
    "(D) Quarta alternativa da questão dois com conteúdo suficiente.",
    "(E) Quinta alternativa da questão dois com conteúdo suficiente."
  ];
  const rows = parseExamPages([{ page: 8, text: lines.join("\n") }], documentHash);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].source_question_number, 1);
  assert.equal(rows[0].options.at(-1).text, "Quinta alternativa da questão um com conteúdo suficiente.");
  assert.equal(rows[1].source_question_number, 2);
  assert.ok(rows[1].prompt.startsWith("Enunciado completo da questão 2"));
  assert.equal(rows[1].options.length, 5);
});

test("remove o caractere privado e o rodapé DATAPREV da última alternativa da página", () => {
  const rows = parseExamPages([{
    page: 8,
    text: [
      "1. Enunciado completo da questão para testar a limpeza do rodapé oficial.",
      "(A) Primeira alternativa com conteúdo suficiente para validar a estrutura.",
      "(B) Segunda alternativa com conteúdo suficiente para validar a estrutura.",
      "(C) Terceira alternativa com conteúdo suficiente para validar a estrutura.",
      "(D) Quarta alternativa com conteúdo suficiente para validar a estrutura.",
      "(E) Quinta alternativa com conteúdo suficiente para validar a estrutura. ",
      "ANALISTA DE TECNOLOGIA DA INFORMAÇÃO ADMINISTRAÇÃO E GOVERNANÇA - TARDE TIPO 1 — PAGINA 8"
    ].join("\n")
  }], documentHash);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].options.at(-1).text, "Quinta alternativa com conteúdo suficiente para validar a estrutura.");
  assert.equal(rows[0].options.at(-1).text.includes("\uF020"), false);
});


test("detecta marcadores de questão em linhas OCR para acionar recuperação por colunas", () => {
  assert.equal(hasQuestionStartMarkerInOcrText(["cabeçalho", "35", "Enunciado da questão", "(A) alternativa"].join("\n"), "multiple_choice"), true);
  assert.equal(hasQuestionStartMarkerInOcrText(["Legislação Acerca de Segurança da Informação e Proteção de Dados 36 Uma universidade federal decidiu modernizar o processo de inscrição do concurso."].join("\n"), "multiple_choice"), true);
  assert.equal(hasQuestionStartMarkerInOcrText(["cabeçalho", "sem numeração", "texto comum"].join("\n"), "multiple_choice"), false);
  assert.equal(hasQuestionStartMarkerInOcrText(["35", "Enunciado da questão", "(A) alternativa"].join("\r"), "multiple_choice"), true);
  assert.equal(hasQuestionStartMarkerInOcrText(["36", "Enunciado da questão", "(A) alternativa"].join("\f"), "multiple_choice"), true);
});

const hasImageMagick = (() => {
  try {
    execFileSync("convert", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

test(
  "remove contornos longos sem apagar texto nem alterar a imagem original",
  { skip: !hasImageMagick },
  () => {
    const directory = mkdtempSync(
      path.join(os.tmpdir(), "editalradar-question-rules-"),
    );
    try {
      const source = path.join(directory, "source.png");
      const output = path.join(directory, "without-rules.png");
      const tsv = [
        "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
        "5\t1\t1\t1\t1\t1\t175\t185\t35\t40\t92\tQUESTÃO",
        "5\t1\t1\t1\t2\t1\t250\t300\t30\t24\t91\ttexto",
        "5\t1\t1\t1\t3\t1\t350\t500\t35\t25\t90\tprova",
      ].join("\n");
      execFileSync("convert", [
        "-size", "600x800", "xc:white",
        "-stroke", "black", "-strokewidth", "3", "-fill", "none",
        "-draw", "rectangle 60,80 540,720",
        "-draw", "rectangle 250,250 500,500",
        "-fill", "black",
        "-draw", "rectangle 180,190 195,215",
        "-draw", "rectangle 255,305 275,320",
        "-draw", "rectangle 355,505 380,520",
        source,
      ]);
      const originalBytes = readFileSync(source);
      const result = removeQuestionLayoutRules(source, tsv, output);
      assert.equal(result.applied, true);
      assert.ok(result.ruleMaskRatio > 0);
      assert.equal(readFileSync(source).equals(originalBytes), true);

      const pixel = (imagePath, x, y) =>
        Number(
          execFileSync(
            "convert",
            [imagePath, "-format", `%[fx:p{${x},${y}}.r]`, "info:"],
            { encoding: "utf8" },
          ).trim(),
        );
      assert.ok(pixel(source, 60, 400) < 0.1);
      assert.ok(pixel(output, 60, 400) > 0.9);
      assert.ok(pixel(output, 250, 400) > 0.9);
      assert.ok(pixel(output, 185, 200) < 0.1);

      const plain = path.join(directory, "plain.png");
      const plainOutput = path.join(directory, "plain-clean.png");
      execFileSync("convert", ["-size", "600x800", "xc:white", plain]);
      const noRules = removeQuestionLayoutRules(plain, tsv, plainOutput);
      assert.equal(noRules.applied, false);
      assert.equal(existsSync(plainOutput), false);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
);


test("planeja recuperações OCR conforme sinais de qualidade da página", () => {
  const weak = buildAdaptiveOcrPlan({
    candidate: {
      text: "Questão 12",
      words: 18,
      meanConfidence: 78,
      structuralQuestionCount: 0,
      questionNumberSequenceAnomalies: 0
    },
    hasQuestionMarker: true
  });
  assert.deepEqual(weak.additionalPsmPasses, [4, 12]);
  const learnedPsm = buildAdaptiveOcrPlan({
    candidate: {
      text: "Questão 12",
      words: 18,
      meanConfidence: 78,
      structuralQuestionCount: 0
    },
    learnedStrategies: ["psm-12"]
  });
  assert.deepEqual(learnedPsm.additionalPsmPasses, [12, 4]);
  assert.equal(weak.tryColumnRecovery, true);
  assert.equal(weak.tryLayoutNormalization, true);
  assert.equal(weak.tryHighResolution, true);

  const healthy = buildAdaptiveOcrPlan({
    candidate: {
      text: "Enunciado completo e alternativas reconhecidas",
      words: 120,
      meanConfidence: 98,
      structuralQuestionCount: 2,
      questionNumberSequenceAnomalies: 0
    }
  });
  assert.deepEqual(healthy.additionalPsmPasses, []);
  assert.equal(healthy.tryColumnRecovery, false);
  assert.equal(healthy.tryHighResolution, false);
});

test("aprende estratégia por classe de página somente após recuperação comprovada", () => {
  const learning = createAdaptiveOcrLearningState();
  const pageClass = "columns:no-structure:low-confidence:has-question-markers";
  learning.record(pageClass, "column_crop", false);
  assert.deepEqual(learning.recommend(pageClass), []);
  learning.record(pageClass, "column_crop", true);
  assert.deepEqual(learning.recommend(pageClass), ["column_crop"]);
  learning.record(pageClass, "layout_rules", true);
  assert.deepEqual(learning.recommend(pageClass), ["layout_rules", "column_crop"]);
  const snapshot = learning.snapshot();
  assert.equal(snapshot[0].strategies.column_crop.attempts, 2);
  assert.equal(snapshot[0].strategies.column_crop.accepted, 1);
});


test("preserva cabeçalhos de questão mesmo quando têm fonte maior que o texto do bloco", () => {
  const rows = [
    "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext"
  ];
  let wordNumber = 1;
  const addLine = (lineNumber, top, height, words) => {
    let left = 40;
    for (const word of words) {
      const width = Math.max(12, word.length * 8);
      rows.push([
        "5", "1", "1", "1", String(lineNumber), String(wordNumber++),
        String(left), String(top), String(width), String(height), "92", word
      ].join("\t"));
      left += width + 5;
    }
  };
  addLine(1, 100, 42, ["QUESTÃO", "25"]);
  addLine(2, 160, 48, ["DIREITO", "ADMINISTRATIVO"]);
  for (let index = 0; index < 8; index += 1) {
    addLine(3 + index, 220 + index * 24, 22, ["Texto", "de", "apoio" + index]);
  }
  const filtered = filterOversizedHeadingLines(rows.join("\n"));
  const parsed = parseTesseractTsv(filtered.tsv);
  assert.match(filtered.tsv, /QUESTÃO/u);
  assert.match(filtered.tsv, /25/u);
  assert.doesNotMatch(filtered.tsv, /DIREITO|ADMINISTRATIVO/u);
  assert.deepEqual(filtered.removedLines, ["DIREITO ADMINISTRATIVO"]);
  assert.match(parsed.text, /QUESTÃO 25/u);
});


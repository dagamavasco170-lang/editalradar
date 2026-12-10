import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  PayloadTooLargeError,
  readBoundedJsonBody,
} from "../_shared/request-body.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_REQUEST_BODY_BYTES = 256_000;
const json = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, ...headers, "Content-Type": "application/json" },
  });

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const anonKey =
  Deno.env.get("SUPABASE_ANON_KEY") ||
  Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ||
  "";

const DOMAIN = "public-exams-br";
const CONTEXTS = new Set([
  "public-exam",
  "exam-board",
  "public-notice",
  "exam-question",
  "exam-syllabus",
  "study-preparation",
  "exam-relevant-legislation",
  "exam-current-affairs",
  "public-career",
]);
const TASKS = new Set([
  "tutor-explanation",
  "question-analysis",
  "error-diagnosis",
  "question-generation",
  "study-planning",
  "spacing-repair",
  "source-validation",
  "evidence-evaluation",
  "belief-revision",
  "failure-analysis",
]);
const RIGHTS: Record<string, string> = {
  own_content: "authorized",
  written_permission: "permission_granted",
  public_domain: "public_domain",
  cc_by: "cc_by",
  cc_by_sa: "cc_by_sa",
  official_publication: "official_publication",
};
const EMAIL = /\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/;
const CPF = /\b\d{3}[.]?\d{3}[.]?\d{3}[-]?\d{2}\b/;
const PHONE = /(?<!\d)(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)?9?\d{4}[- ]?\d{4}(?!\d)/;

const isObject = (value: unknown): value is Record<string, any> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function httpsUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password)
      return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function containsPersonalData(value: unknown): boolean {
  const text = JSON.stringify(value ?? "");
  return EMAIL.test(text) || CPF.test(text) || PHONE.test(text);
}

function csvSafeText(value: unknown, max = 12000): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

async function requireAdmin(req: Request) {
  const authorization = req.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ")
    ? authorization.slice(7).trim()
    : "";
  if (!token) throw new Error("Autenticação obrigatória.");
  if (!supabaseUrl || !serviceKey || !anonKey)
    throw new Error("Configuração do Supabase incompleta.");

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: "Bearer " + token } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await userClient.auth.getUser(token);
  if (error || !data?.user) throw new Error("Sessão inválida ou expirada.");
  if (data.user.app_metadata?.role !== "admin")
    throw new Error(
      "Somente administradores podem acessar o treinamento da Radar AI.",
    );
  return {
    user: data.user,
    service: createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
  };
}

async function fetchQuestion(service: any, questionId: number) {
  const { data: question, error } = await service
    .from("study_questions")
    .select(
      "id,discipline,topic,difficulty,board,exam_name,exam_year,prompt,options,explanation,source_url,rights_holder,license_status,license_proof_url,published,origin,review_status,reviewed_at,source_license,source_attribution,content_license,rights_basis",
    )
    .eq("id", questionId)
    .maybeSingle();
  if (error) throw error;
  if (!question || question.published !== true)
    throw new Error("Questão não encontrada ou não publicada.");
  const { data: answer, error: answerError } = await service
    .from("study_question_answers")
    .select("answer,explanation")
    .eq("question_id", questionId)
    .maybeSingle();
  if (answerError) throw answerError;
  if (!answer?.answer)
    throw new Error("A questão não tem gabarito registrado.");
  return { question, answer };
}

async function listCandidates(service: any) {
  const { data, error } = await service
    .from("study_questions")
    .select(
      "id,discipline,topic,difficulty,board,exam_name,exam_year,prompt,options,explanation,source_url,rights_holder,license_status,license_proof_url,origin,review_status,source_license,source_attribution,content_license",
    )
    .eq("published", true)
    .order("id", { ascending: false })
    .limit(1000);
  if (error) throw error;
  const rows = data || [];
  const ids = rows.map((row: any) => row.id);
  const answerMap = new Map<number, any>();
  const curated = new Set<number>();
  if (ids.length) {
    const [answers, examples] = await Promise.all([
      service
        .from("study_question_answers")
        .select("question_id,answer,explanation")
        .in("question_id", ids),
      service
        .from("radar_ai_training_examples")
        .select("source_question_id")
        .in("source_question_id", ids),
    ]);
    if (answers.error) throw answers.error;
    if (examples.error) throw examples.error;
    for (const row of answers.data || [])
      answerMap.set(Number(row.question_id), row);
    for (const row of examples.data || [])
      if (row.source_question_id != null)
        curated.add(Number(row.source_question_id));
  }

  return rows.map((row: any) => {
    const answer = answerMap.get(Number(row.id));
    const options = Array.isArray(row.options) ? row.options : [];
    const correct = options.find(
      (option: any) =>
        String(option?.id || "").toLowerCase() ===
        String(answer?.answer || "").toLowerCase(),
    );
    const explanation = csvSafeText(
      answer?.explanation || row.explanation,
      5000,
    );
    const suggestedTarget =
      answer?.answer && correct?.text
        ? "Gabarito: " +
          String(answer.answer).toUpperCase() +
          " — " +
          String(correct.text).trim() +
          (explanation ? ". Justificativa: " + explanation : "")
        : "";
    return {
      ...row,
      options,
      suggested_target: suggestedTarget,
      already_curated: curated.has(Number(row.id)),
    };
  });
}

async function curateQuestion(
  service: any,
  user: any,
  body: Record<string, any>,
) {
  const questionId = Number(body.questionId);
  if (!Number.isSafeInteger(questionId) || questionId <= 0)
    throw new Error("ID da questão inválido.");
  const examContext = csvSafeText(body.examContext, 60);
  const task = csvSafeText(body.task || "question-analysis", 60);
  const split = csvSafeText(body.datasetSplit || "train", 20);
  const rightsBasis = csvSafeText(body.trainingRightsBasis, 40);
  let proofUrl = httpsUrl(body.trainingRightsProofUrl);
  const rightsNote = csvSafeText(body.trainingRightsNote, 1000);
  const target = csvSafeText(body.target, 5000);

  if (!CONTEXTS.has(examContext))
    throw new Error("Contexto de concurso inválido.");
  if (!TASKS.has(task)) throw new Error("Tarefa de treinamento inválida.");
  if (!["train", "validation", "test"].includes(split))
    throw new Error("Divisão do conjunto inválida.");
  if (!Object.hasOwn(RIGHTS, rightsBasis))
    throw new Error("Fundamento de direitos de treinamento inválido.");
  if (rightsNote.length < 20)
    throw new Error(
      "Explique o fundamento de uso em pelo menos 20 caracteres.",
    );

  const { question, answer } = await fetchQuestion(service, questionId);
  if (!httpsUrl(question.source_url))
    throw new Error("A questão não possui uma fonte HTTPS válida.");
  if (rightsBasis === "official_publication") {
    if (question.origin !== "exam_import") {
      throw new Error(
        "O fundamento publicação oficial só pode ser usado para questão importada de uma banca/órgão.",
      );
    }
    const { data: imported, error: importError } = await service
      .from("study_exam_question_imports")
      .select(
        "rights_review_status,status,rights_basis,source_license,license_proof_url",
      )
      .eq("published_question_id", questionId)
      .maybeSingle();
    if (importError) throw importError;
    if (
      !imported ||
      imported.status !== "published" ||
      imported.rights_review_status !== "accepted" ||
      imported.rights_basis !== "official_publication"
    ) {
      throw new Error(
        "A questão não possui revisão de direitos aprovada no registro de importação oficial.",
      );
    }
    proofUrl =
      proofUrl ||
      httpsUrl(imported.license_proof_url) ||
      httpsUrl(question.source_url);
    if (rightsNote.length < 20)
      throw new Error(
        "Registre a autorização específica para treinamento e seu escopo; publicação oficial, isoladamente, não substitui essa confirmação.",
      );
  }
  if (question.origin === "exam_import" && rightsBasis === "own_content") {
    throw new Error(
      "Uma questão importada de banca não pode ser declarada conteúdo próprio do EditalRadar.",
    );
  }
  const prompt = [
    "Contexto: concurso público brasileiro.",
    "Disciplina: " + csvSafeText(question.discipline, 100),
    "Assunto: " + csvSafeText(question.topic, 160),
    "Banca: " + csvSafeText(question.board, 80),
    "Concurso: " +
      csvSafeText(question.exam_name, 180) +
      " (" +
      String(question.exam_year || "") +
      ")",
    "Enunciado: " + csvSafeText(question.prompt, 5000),
    "Alternativas:",
    ...(Array.isArray(question.options)
      ? question.options.map(
          (option: any) =>
            String(option?.id || "").toUpperCase() +
            ") " +
            csvSafeText(option?.text, 1000),
        )
      : []),
  ].join("\n");
  const finalTarget =
    target ||
    (answer.answer && (answer.explanation || question.explanation)
      ? "Gabarito: " +
        String(answer.answer).toUpperCase() +
        ". Justificativa: " +
        csvSafeText(answer.explanation || question.explanation, 4500)
      : "");
  if (finalTarget.length < 40) {
    throw new Error(
      "Inclua uma explicação revisada de pelo menos 40 caracteres junto do gabarito.",
    );
  }
  if (containsPersonalData({ prompt, target: finalTarget }))
    throw new Error(
      "O exemplo parece conter dados pessoais; remova-os antes de incluir no treinamento.",
    );

  proofUrl =
    proofUrl ||
    httpsUrl(question.license_proof_url) ||
    httpsUrl(question.source_url);
  if (!proofUrl)
    throw new Error(
      "A questão não possui link HTTPS para registrar sua origem e comprovante.",
    );
  if (rightsNote.length < 20)
    throw new Error(
      "Explique o fundamento de uso em pelo menos 20 caracteres.",
    );
  const references = [
    {
      title: csvSafeText(question.exam_name || question.topic, 180),
      url: question.source_url,
    },
    { title: "Comprovante de direitos para treinamento", url: proofUrl },
  ];
  const now = new Date().toISOString();
  const payload = {
    example_key: "study-question-" + question.id,
    source_question_id: question.id,
    domain: DOMAIN,
    exam_context: examContext,
    task,
    input: { prompt },
    target: finalTarget,
    rubric: [
      "Gabarito fiel ao registro oficial ou aprovado da questão.",
      "Explicação correta, clara e adequada à preparação para concurso público brasileiro.",
      "Não inventar legislação, fonte ou fundamento ausente nas referências.",
    ],
    references_json: references,
    rights_status: RIGHTS[rightsBasis],
    review_status: "approved",
    dataset_split: split,
    reviewed_by: user.id,
    reviewed_at: now,
    training_rights_basis: rightsBasis,
    training_rights_proof_url: proofUrl,
    training_rights_note: rightsNote,
    training_rights_checked_by: user.id,
    training_rights_checked_at: now,
    metadata: {
      source_origin: question.origin,
      source_license_status: question.license_status,
      source_rights_basis: question.rights_basis,
      source_question_id: question.id,
      source_attribution: csvSafeText(question.source_attribution, 1000),
    },
  };

  const { data: existing, error: existingError } = await service
    .from("radar_ai_training_examples")
    .select("id")
    .eq("example_key", payload.example_key)
    .maybeSingle();
  if (existingError) throw existingError;
  if (existing)
    throw new Error("Esta questão já foi incluída no conjunto de treinamento.");

  const { data, error } = await service
    .from("radar_ai_training_examples")
    .insert(payload)
    .select("id,example_key,source_question_id,review_status,dataset_split")
    .single();
  if (error) throw error;
  return data;
}

function normalizeExamGroupPart(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function examGroupKey(row: Record<string, any>): string | null {
  const board = normalizeExamGroupPart(row.board);
  const exam = normalizeExamGroupPart(row.exam_name);
  const year = Number(row.exam_year);
  if (!board || !exam || !Number.isInteger(year) || year < 1900 || year > 2200)
    return null;
  return board + "|" + exam + "|" + String(year);
}

function assignExamGroupSplits(imports: any[]) {
  const grouped = new Map<string, any[]>();
  const documents = new Set<string>();
  for (const row of imports) {
    const key = examGroupKey(row);
    if (!key) continue;
    const group = grouped.get(key) || [];
    group.push(row);
    grouped.set(key, group);
    const fingerprint = String(row.source_document_sha256 || "");
    if (/^[a-f0-9]{64}$/i.test(fingerprint)) documents.add(fingerprint);
  }

  const groups = [...grouped.entries()].sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]),
  );
  const counts = { train: 0, validation: 0, test: 0 };
  const assignment = new Map<string, string>();

  // A single contest cannot provide independent train/validation/test evidence.
  if (groups.length < 3) {
    for (const [key, rows] of groups) {
      assignment.set(key, "train");
      counts.train += rows.length;
    }
    return {
      assignment,
      counts,
      examGroupCount: groups.length,
      documentCount: documents.size,
      splitsReady: false,
      splitWarning:
        "São necessários pelo menos 3 concursos distintos para separar treino, validação e teste sem vazamento.",
    };
  }

  const total = imports.length;
  const buckets = [
    { split: "train", ratio: 0.8, count: 0 },
    { split: "validation", ratio: 0.1, count: 0 },
    { split: "test", ratio: 0.1, count: 0 },
  ];
  for (const [key, rows] of groups) {
    const bucket = [...buckets].sort((a, b) => {
      const aDeficit = (total * a.ratio - a.count) / a.ratio;
      const bDeficit = (total * b.ratio - b.count) / b.ratio;
      return bDeficit - aDeficit || buckets.indexOf(a) - buckets.indexOf(b);
    })[0];
    bucket.count += rows.length;
    assignment.set(key, bucket.split);
  }
  for (const bucket of buckets)
    counts[bucket.split as keyof typeof counts] = bucket.count;
  return {
    assignment,
    counts,
    examGroupCount: groups.length,
    documentCount: documents.size,
    splitsReady: true,
    splitWarning: null,
  };
}

async function _curateOfficialCorpus(service: any, user: any) {
  const { data: grants, error: grantError } = await service
    .from("radar_ai_training_authorizations")
    .select("id,authorization_key,source_context")
    .eq("scope", "official_exam_questions")
    .eq("rights_basis", "official_publication")
    .eq("is_active", true)
    .order("confirmed_at", { ascending: false })
    .limit(1);
  if (grantError) throw grantError;
  const activeGrant = (grants || [])[0];
  if (!activeGrant)
    throw new Error(
      "Não existe autorização global ativa para o corpus oficial.",
    );

  const { data: imports, error: importError } = await service
    .from("study_exam_question_imports")
    .select(
      "published_question_id,board,exam_name,exam_year,source_url,exam_pdf_url,gabarito_source_url,source_document_sha256,source_page,source_question_number,suggested_answer,rights_basis,official_release_verified,rights_holder,license_proof_url,source_terms_url,source_license,source_attribution,rights_review_status,status",
    )
    .eq("status", "published")
    .eq("rights_review_status", "accepted")
    .eq("rights_basis", "official_publication")
    .eq("official_release_verified", true)
    .not("published_question_id", "is", null)
    .not("source_document_sha256", "is", null)
    .order("published_question_id", { ascending: true })
    .limit(1000);
  if (importError) throw importError;
  const eligibleImports = (imports || []) as Array<Record<string, any>>;
  if (!eligibleImports.length) {
    return {
      eligible: 0,
      curated: 0,
      already_curated: 0,
      rejected: 0,
      documents: 0,
      split_counts: { train: 0, validation: 0, test: 0 },
    };
  }

  const questionIds = [
    ...new Set(
      eligibleImports
        .map((row) => Number(row.published_question_id))
        .filter(Number.isSafeInteger),
    ),
  ];
  const [questionsResult, answersResult, existingResult] = await Promise.all([
    service
      .from("study_questions")
      .select(
        "id,discipline,topic,difficulty,board,exam_name,exam_year,prompt,options,explanation,source_url,rights_holder,license_status,license_proof_url,origin,review_status,source_license,source_attribution,content_license,rights_basis",
      )
      .in("id", questionIds)
      .eq("published", true),
    service
      .from("study_question_answers")
      .select("question_id,answer,explanation")
      .in("question_id", questionIds),
    service
      .from("radar_ai_training_examples")
      .select("source_question_id,example_key,curation_method,review_status")
      .in("source_question_id", questionIds),
  ]);
  if (questionsResult.error) throw questionsResult.error;
  if (answersResult.error) throw answersResult.error;
  if (existingResult.error) throw existingResult.error;

  const questionRows = (questionsResult.data || []) as Array<
    Record<string, any>
  >;
  const answerRows = (answersResult.data || []) as Array<Record<string, any>>;
  const existingRows = (existingResult.data || []) as Array<
    Record<string, any>
  >;
  const questionMap = new Map<number, Record<string, any>>();
  for (const row of questionRows) questionMap.set(Number(row.id), row);
  const answerMap = new Map<number, Record<string, any>>();
  for (const row of answerRows) answerMap.set(Number(row.question_id), row);
  const existingByQuestion = new Map<number, Record<string, any>>();
  for (const row of existingRows) {
    if (row.source_question_id != null)
      existingByQuestion.set(Number(row.source_question_id), row);
  }
  const {
    assignment,
    counts,
    examGroupCount,
    documentCount,
    splitsReady,
    splitWarning,
  } = assignExamGroupSplits(eligibleImports);
  const now = new Date().toISOString();
  const payloads: any[] = [];
  const updateFlags: boolean[] = [];
  const reasons: Record<string, number> = {};
  let alreadyCurated = 0;

  const reject = (reason: string) => {
    reasons[reason] = (reasons[reason] || 0) + 1;
  };
  for (const source of eligibleImports) {
    const questionId = Number(source.published_question_id);
    const existingRow = existingByQuestion.get(questionId);
    if (
      existingRow &&
      existingRow.curation_method !== "automated_quality_gate"
    ) {
      alreadyCurated += 1;
      continue;
    }
    const question = questionMap.get(questionId);
    const answer = answerMap.get(questionId);
    if (!question || question.origin !== "exam_import") {
      reject("questao_nao_encontrada_ou_origem_invalida");
      continue;
    }
    if (!answer?.answer) {
      reject("sem_gabarito");
      continue;
    }
    const sourceUrl =
      httpsUrl(question.source_url) || httpsUrl(source.source_url);
    const proofUrl =
      httpsUrl(source.license_proof_url) ||
      httpsUrl(question.license_proof_url) ||
      sourceUrl;
    if (!sourceUrl || !proofUrl) {
      reject("sem_fonte_https");
      continue;
    }
    const sourceDocument = String(source.source_document_sha256 || "");
    if (!/^[a-f0-9]{64}$/i.test(sourceDocument)) {
      reject("sem_fingerprint_do_documento");
      continue;
    }
    const groupKey = examGroupKey(source as Record<string, any>);
    if (!groupKey) {
      reject("metadados_do_concurso_invalidos");
      continue;
    }
    const split = assignment.get(groupKey);
    if (!split) {
      reject("grupo_do_concurso_nao_classificado");
      continue;
    }

    const options = Array.isArray(question.options) ? question.options : [];
    const correct = options.find(
      (option: any) =>
        String(option?.id || "").toLowerCase() ===
        String(answer.answer).toLowerCase(),
    );
    const explanation = csvSafeText(
      answer.explanation || question.explanation || "",
      5000,
    );
    const hasPedagogicalExplanation =
      explanation.length >= 80 &&
      !/(gabarito definitivo publicado|consulte a publicação oficial|gabarito oficial publicado)/i.test(
        explanation,
      );
    const correctText = csvSafeText(correct?.text, 1200);
    if (!correctText) {
      reject("gabarito_sem_alternativa_correspondente");
      continue;
    }

    const prompt = [
      "Contexto: concurso público brasileiro.",
      "Disciplina: " + csvSafeText(question.discipline, 100),
      "Assunto: " + csvSafeText(question.topic, 160),
      "Banca: " + csvSafeText(source.board || question.board, 80),
      "Concurso: " +
        csvSafeText(source.exam_name || question.exam_name, 180) +
        " (" +
        String(source.exam_year || question.exam_year || "") +
        ")",
      "Enunciado: " + csvSafeText(question.prompt, 5000),
      "Alternativas:",
      ...options.map(
        (option: any) =>
          String(option?.id || "").toUpperCase() +
          ") " +
          csvSafeText(option?.text, 1000),
      ),
    ].join("\n");
    const task = hasPedagogicalExplanation
      ? "question-analysis"
      : "source-validation";
    const target = hasPedagogicalExplanation
      ? "Gabarito oficial: " +
        String(answer.answer).toUpperCase() +
        ". Alternativa correta: " +
        correctText +
        ". Justificativa publicada: " +
        explanation
      : "Gabarito oficial: " +
        String(answer.answer).toUpperCase() +
        ". Alternativa correta: " +
        correctText +
        ". Limite da evidência: o registro importado contém o gabarito oficial, mas não apresenta justificativa pedagógica detalhada. Não invente explicação, lei ou fundamento que não esteja na fonte.";
    if (containsPersonalData({ prompt, target })) {
      reject("possivel_dado_pessoal");
      continue;
    }

    const keyUrl = httpsUrl(source.gabarito_source_url) || sourceUrl;
    const note =
      "Autorização global registrada pelo responsável do projeto em 2026-11-28. Questão publicada oficialmente, publicação verificada e revisão de direitos aceita no EditalRadar; filtros automáticos validaram gabarito, alternativa, fontes HTTPS e privacidade.";
    payloads.push({
      example_key: "official-exam-question-" + questionId,
      source_question_id: questionId,
      domain: DOMAIN,
      exam_context: "exam-question",
      task,
      input: { prompt },
      target,
      rubric: [
        "Gabarito e alternativa correta correspondem ao registro da prova.",
        "Justificativa é clara, fundamentada e adequada a concursos públicos brasileiros.",
        "Não inventar lei, súmula, artigo ou fundamento ausente das fontes.",
      ],
      references_json: [
        {
          title:
            csvSafeText(
              source.exam_name || question.exam_name || question.topic,
              180,
            ) + " — prova oficial",
          url: sourceUrl,
        },
        { title: "Gabarito oficial da banca", url: keyUrl },
        { title: "Registro de publicação oficial e direitos", url: proofUrl },
      ],
      rights_status: "official_publication",
      review_status: "auto_approved",
      dataset_split: split,
      reviewed_by: null,
      reviewed_at: now,
      training_rights_basis: "official_publication",
      training_rights_proof_url: proofUrl,
      training_rights_note: note,
      training_rights_checked_by: null,
      training_rights_checked_at: now,
      authorization_id: activeGrant.id,
      curation_method: "automated_quality_gate",
      metadata: {
        source_origin: "exam_import",
        source_license_status: question.license_status,
        source_rights_basis: source.rights_basis,
        source_document_sha256: sourceDocument,
        exam_group_key: groupKey,
        exam_board: source.board,
        exam_name: source.exam_name,
        exam_year: source.exam_year,
        source_page: source.source_page,
        source_question_number: source.source_question_number,
        source_attribution: csvSafeText(
          source.source_attribution || question.source_attribution,
          1000,
        ),
        official_release_verified: true,
        rights_review_status: "accepted",
        curation_method: "automated_quality_gate",
        curation_actor: "radar-ai-training-service",
        authorization_key: activeGrant.authorization_key,
        authorization_source_context: activeGrant.source_context,
        triggered_by_admin_id: user.id,
        answer_kind: hasPedagogicalExplanation
          ? "official-answer-with-explanation"
          : "official-answer-key-only",
        pedagogical_explanation_available: hasPedagogicalExplanation,
        quality_checks: [
          "published_question",
          "official_release_verified",
          "accepted_rights_record",
          "answer_matches_option",
          "https_sources",
          "personal_data_pattern_screen",
        ],
      },
    });
    updateFlags.push(Boolean(existingRow));
  }

  let inserted = 0;
  let updated = 0;
  for (let offset = 0; offset < payloads.length; offset += 50) {
    const batch = payloads.slice(offset, offset + 50);
    const flags = updateFlags.slice(offset, offset + 50);
    const { data, error } = await service
      .from("radar_ai_training_examples")
      .upsert(batch, { onConflict: "example_key" })
      .select("id");
    if (error) throw error;
    const written = (data || []).length;
    const batchUpdated = flags.slice(0, written).filter(Boolean).length;
    updated += batchUpdated;
    inserted += written - batchUpdated;
  }
  return {
    eligible: eligibleImports.length,
    curated: inserted + updated,
    inserted,
    updated,
    already_curated: alreadyCurated,
    rejected: Object.values(reasons).reduce((sum, value) => sum + value, 0),
    rejected_reasons: reasons,
    documents: documentCount,
    exam_groups: examGroupCount,
    split_counts: counts,
    splits_ready: splitsReady,
    split_warning: splitWarning,
    split_policy: "board_exam_name_year_grouped_80_10_10_greedy",
  };
}

async function exportSft(service: any) {
  const { data: activeGrants, error: grantError } = await service
    .from("radar_ai_training_authorizations")
    .select("id")
    .eq("is_active", true);
  if (grantError) throw grantError;
  const activeGrantIds = new Set(
    (activeGrants || []).map((grant: any) => String(grant.id)),
  );

  const { data, error } = await service
    .from("radar_ai_training_examples")
    .select(
      "example_key,domain,exam_context,task,input,target,rubric,references_json,rights_status,review_status,dataset_split,reviewed_by,reviewed_at,training_rights_basis,training_rights_proof_url,training_rights_note,training_rights_checked_by,training_rights_checked_at,authorization_id,curation_method,metadata",
    )
    .eq("domain", DOMAIN)
    .in("review_status", ["approved", "auto_approved"])
    .not("training_rights_checked_at", "is", null)
    .not("training_rights_basis", "is", null)
    .not("training_rights_proof_url", "is", null)
    .order("created_at", { ascending: true })
    .limit(2000);
  if (error) throw error;
  const rows = (data || []).filter((row: any) => {
    const manualReviewIsValid =
      row.review_status === "approved" &&
      row.curation_method === "manual" &&
      Boolean(row.reviewed_by) &&
      Boolean(row.training_rights_checked_by);
    const automatedCurationIsValid =
      row.review_status === "auto_approved" &&
      row.curation_method === "automated_quality_gate" &&
      Boolean(row.authorization_id) &&
      activeGrantIds.has(String(row.authorization_id)) &&
      row.reviewed_by == null &&
      row.training_rights_checked_by == null;
    return (
      (manualReviewIsValid || automatedCurationIsValid) &&
      CONTEXTS.has(row.exam_context) &&
      Object.hasOwn(RIGHTS, row.training_rights_basis) &&
      httpsUrl(row.training_rights_proof_url) &&
      csvSafeText(row.training_rights_note, 1000).length >= 20 &&
      !containsPersonalData({ input: row.input, target: row.target })
    );
  });
  return {
    filename: "radar-ai-sft-approved.jsonl",
    records: rows,
    count: rows.length,
  };
}

async function exportDpo(service: any) {
  const { data, error } = await service
    .from("radar_ai_training_preferences")
    .select(
      "pair_key,domain,exam_context,task,prompt,chosen,rejected,references_json,rights_status,review_status,dataset_split,reviewed_by,reviewed_at,training_rights_basis,training_rights_proof_url,training_rights_note,training_rights_checked_by,training_rights_checked_at",
    )
    .eq("domain", DOMAIN)
    .eq("review_status", "approved")
    .not("reviewed_by", "is", null)
    .not("training_rights_checked_by", "is", null)
    .not("training_rights_checked_at", "is", null)
    .not("training_rights_basis", "is", null)
    .not("training_rights_proof_url", "is", null)
    .order("created_at", { ascending: true })
    .limit(2000);
  if (error) throw error;
  const rows = (data || []).filter(
    (row: any) =>
      CONTEXTS.has(row.exam_context) &&
      Object.hasOwn(RIGHTS, row.training_rights_basis) &&
      httpsUrl(row.training_rights_proof_url) &&
      csvSafeText(row.training_rights_note, 1000).length >= 20 &&
      !containsPersonalData({
        prompt: row.prompt,
        chosen: row.chosen,
        rejected: row.rejected,
      }),
  );
  return {
    filename: "radar-ai-dpo-approved.jsonl",
    records: rows,
    count: rows.length,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS")
    return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST")
    return json({ error: "Método não permitido." }, 405);

  let body: unknown;
  try {
    body = await readBoundedJsonBody(req, MAX_REQUEST_BODY_BYTES);
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return json({ error: "Solicitação excede o limite permitido." }, 413);
    }
    return json({ error: "JSON inválido." }, 400);
  }
  if (!isObject(body)) return json({ error: "Corpo inválido." }, 400);

  try {
    const { user, service } = await requireAdmin(req);
    switch (body.mode) {
      case "list_candidates": {
        const candidates = await listCandidates(service);
        return json({
          ok: true,
          candidates,
          candidate_count: candidates.length,
        });
      }
      case "curate_question": {
        const example = await curateQuestion(service, user, body);
        return json({ ok: true, example });
      }
      case "curate_official_corpus": {
        return json(
          {
            error:
              "A curadoria em lote do corpus oficial está suspensa até a verificação independente da origem e do escopo da autorização. Faça a revisão individual de direitos por questão.",
          },
          409,
        );
      }
      case "export_sft": {
        const dataset = await exportSft(service);
        return json({ ok: true, ...dataset });
      }
      case "export_dpo": {
        const dataset = await exportDpo(service);
        return json({ ok: true, ...dataset });
      }
      default:
        return json({ error: "Modo de treinamento desconhecido." }, 400);
    }
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Falha na operação de treinamento.";
    const status = /Sessão|Autenticação|administradores/.test(message)
      ? 401
      : 400;
    return json({ error: message.slice(0, 1000) }, status);
  }
});

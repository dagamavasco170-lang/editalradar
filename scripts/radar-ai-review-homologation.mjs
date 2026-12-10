import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.RADAR_HOMOLOGATION_SUPABASE_URL || "";
const publishableKey = process.env.RADAR_HOMOLOGATION_PUBLISHABLE_KEY || "";
const secretKey = process.env.RADAR_HOMOLOGATION_SECRET_KEY || "";

function requireLocalSupabaseUrl(value) {
  const url = new URL(value);
  assert.ok(
    ["127.0.0.1", "localhost", "::1"].includes(url.hostname),
    "Homologation must run only against the disposable loopback Supabase stack.",
  );
  return url.toString().replace(/\/$/, "");
}

assert.ok(supabaseUrl, "RADAR_HOMOLOGATION_SUPABASE_URL is required.");
assert.ok(publishableKey, "RADAR_HOMOLOGATION_PUBLISHABLE_KEY is required.");
assert.ok(secretKey, "RADAR_HOMOLOGATION_SECRET_KEY is required.");
const localUrl = requireLocalSupabaseUrl(supabaseUrl);

const authOptions = {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
};
const service = createClient(localUrl, secretKey, authOptions);
const apiKey = publishableKey;
const functionUrl = (name) => localUrl + "/functions/v1/" + name;
const digest = (value) =>
  createHash("sha256").update(value, "utf8").digest("hex");
const password = () => randomBytes(32).toString("base64url");
const email = (label) =>
  "radar-homologation-" + label + "-" + randomUUID() + "@example.invalid";
const passed = (label) => process.stdout.write("PASS · " + label + "\n");

async function createIdentity(label, role) {
  const credentials = { email: email(label), password: password() };
  const { data: created, error: createError } =
    await service.auth.admin.createUser({
      ...credentials,
      email_confirm: true,
      app_metadata: { role },
    });
  assert.ifError(createError);
  assert.ok(created.user?.id, "Auth user should be created.");
  assert.equal(created.user.app_metadata?.role, role);

  const client = createClient(localUrl, publishableKey, authOptions);
  const { data: signedIn, error: signInError } =
    await client.auth.signInWithPassword(credentials);
  assert.ifError(signInError);
  assert.equal(signedIn.user?.id, created.user.id);
  assert.equal(signedIn.user?.app_metadata?.role, role);
  assert.ok(signedIn.session?.access_token);
  return {
    id: created.user.id,
    email: credentials.email,
    client,
    accessToken: signedIn.session.access_token,
  };
}

async function callFunction(identity, name, body) {
  const response = await fetch(functionUrl(name), {
    method: "POST",
    headers: {
      apikey: apiKey,
      Authorization: "Bearer " + identity.accessToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  const payload = await response.json().catch(() => ({}));
  return { status: response.status, payload };
}

function buildTutorSnapshot(question, answerRow) {
  const options = question.options
    .slice(0, 8)
    .map((option, index) => ({
      id: String(
        option?.id ?? option?.label ?? String.fromCharCode(65 + index),
      ),
      text: String(option?.text ?? option?.label ?? option?.value ?? "").trim(),
    }))
    .filter((option) => option.text);
  const answerLabel = String(answerRow.answer).trim().toUpperCase();
  const correctOption = options.find(
    (option) => option.id.toUpperCase() === answerLabel,
  );
  assert.ok(correctOption, "Fixture answer must match a published option.");

  const sourceId = "question:" + question.id;
  const sourceUrl = new URL(String(question.source_url)).toString();
  const title = [
    question.board || "Banca não informada",
    question.exam_name || "Prova cadastrada",
    question.exam_year || "",
    "Questão " + question.id,
  ]
    .filter(Boolean)
    .join(" · ");
  const explanation = String(
    answerRow.explanation || question.explanation || "",
  );
  const sourceText = [
    "Enunciado: " + String(question.prompt || ""),
    "Alternativas: " +
      options.map((option) => option.id + ") " + option.text).join(" | "),
    "Gabarito cadastrado: " +
      answerLabel +
      (correctOption ? " — " + correctOption.text : ""),
    "Justificativa cadastrada: " + explanation,
  ].join("\n");

  // Reproduce the exact official-question context serialized by
  // buildOfficialQuestionContext() in official-question-context.js. The tutor's
  // immutable candidate hash includes this field, so the fixture must not omit it.
  const officialContextItem = {
    id: String(question.id),
    subject: String(question.discipline || "").trim(),
    topic: String(question.topic || "").trim(),
    exam: String(question.exam_name || "").trim(),
    board: String(question.board || "").trim(),
    year: Number(question.exam_year || question.examYear) || null,
    statement: String(question.prompt ?? ""),
    options: Array.isArray(question.options)
      ? question.options.map((option) =>
          String(option?.text ?? option?.label ?? option?.value ?? ""),
        )
      : [],
    answer: correctOption.text,
    explanation: String(answerRow.explanation || question.explanation || ""),
    provenance: {
      sourceUrl: sourceUrl.trim(),
      documentSha256: String(question.source_document_sha256 || "").trim(),
      page: Number(question.source_page),
      questionNumber: Number(question.source_question_number),
    },
  };
  const officialContext = JSON.stringify([officialContextItem]);
  const sourceSnapshot = {
    id: sourceId,
    title,
    url: sourceUrl,
    text: sourceText,
    officialContext,
  };
  return { sourceId, sourceUrl, title, sourceText, sourceSnapshot };
}

async function insertCandidate({
  id,
  questionId,
  createdBy,
  requestHash,
  sourceSnapshot,
  answer,
}) {
  const { data, error } = await service
    .from("radar_ai_tutor_candidates")
    .insert({
      id,
      question_id: questionId,
      created_by: createdBy,
      request_sha256: requestHash,
      answer,
      source_snapshot: sourceSnapshot,
      source_snapshot_sha256: digest(JSON.stringify(sourceSnapshot)),
      validator_assessment:
        "literal-match-only; semantic-entailment-not-evaluated",
    })
    .select("id,status,created_by,question_id")
    .single();
  assert.ifError(error);
  return data;
}

async function main() {
  const admin = await createIdentity("admin", "admin");
  const student = await createIdentity("student", "student");
  const observer = await createIdentity("observer", "student");
  passed(
    "three independent Auth identities created and signed in (admin + 2 students)",
  );

  // This fixture simulates the persisted official-import contract on the disposable
  // local stack only. It uses synthetic example.invalid URLs and hashes; no real
  // exam text or external publication is represented.
  const sourceDocumentHash = digest(
    "synthetic-homologation-pdf:" + randomUUID(),
  );
  const sourceFingerprint = digest(
    "synthetic-homologation-question:" + randomUUID(),
  );
  const answerKeyHash = digest(
    "synthetic-homologation-answer-key:" + randomUUID(),
  );
  const sourcePdfUrl =
    "https://example.invalid/radar-ai-homologation-fixture.pdf";
  const sourcePageUrl = "https://example.invalid/radar-ai-homologation-fixture";
  const answerKeyUrl =
    "https://example.invalid/radar-ai-homologation-answer-key.pdf";
  const reviewedAt = new Date().toISOString();
  const questionInsert = {
    discipline: "Direito Administrativo",
    topic: "Homologação de revisão humana",
    difficulty: "Fácil",
    board: "EditalRadar — fixture sintético local",
    exam_name: "Ensaio sintético de homologação do Professor IA",
    exam_year: 2026,
    prompt:
      "Qual alternativa identifica o princípio expressamente descrito no texto de referência?",
    options: [
      { id: "A", text: "A Administração atua conforme a lei." },
      { id: "B", text: "A Administração atua sem qualquer limite." },
    ],
    explanation:
      "O texto de referência vincula a Administração ao princípio da legalidade.",
    source_url: sourcePdfUrl,
    rights_holder:
      "Fixture sintético local — não corresponde a publicação real",
    license_status: "official_publication",
    published: true,
    created_by: admin.id,
    origin: "exam_import",
    review_status: "admin_approved",
    reviewed_at: reviewedAt,
    rights_basis: "official_publication",
    source_document_sha256: sourceDocumentHash,
    source_page: 1,
    source_question_number: 1,
    source_fingerprint: sourceFingerprint,
  };
  const { data: question, error: questionError } = await service
    .from("study_questions")
    .insert(questionInsert)
    .select("*")
    .single();
  assert.ifError(questionError);
  const questionId = Number(question.id);

  const { error: importError } = await service
    .from("study_exam_question_imports")
    .insert({
      board: questionInsert.board,
      exam_name: questionInsert.exam_name,
      exam_year: questionInsert.exam_year,
      discipline: questionInsert.discipline,
      topic: questionInsert.topic,
      difficulty: questionInsert.difficulty,
      question_format: "multiple_choice",
      role_name: "Fixture local",
      source_url: sourcePageUrl,
      exam_pdf_url: sourcePdfUrl,
      source_document_sha256: sourceDocumentHash,
      source_page: 1,
      source_question_number: 1,
      prompt: questionInsert.prompt,
      options: questionInsert.options,
      suggested_answer: "a",
      fingerprint: sourceFingerprint,
      rights_basis: "official_publication",
      official_release_verified: true,
      rights_holder: questionInsert.rights_holder,
      rights_review_status: "accepted",
      status: "published",
      created_by: admin.id,
      reviewed_by: admin.id,
      reviewed_at: reviewedAt,
      published_question_id: questionId,
      gabarito_source_url: answerKeyUrl,
      gabarito_document_sha256: answerKeyHash,
      review_notes:
        "Fixture sintético de homologação no Supabase descartável; não representa prova ou documento real.",
    });
  assert.ifError(importError);

  const answerRow = {
    question_id: questionId,
    answer: "A",
    explanation:
      "O texto de referência vincula a Administração ao princípio da legalidade.",
    created_by: admin.id,
  };
  const { error: answerError } = await service
    .from("study_question_answers")
    .insert(answerRow);
  assert.ifError(answerError);

  const progress = {
    attempts: [{ questionId: String(questionId), correct: true }],
    saved: [],
    simulations: [],
  };
  const { error: progressError } = await service.from("user_data").upsert(
    {
      user_id: student.id,
      question_progress: progress,
    },
    { onConflict: "user_id" },
  );
  assert.ifError(progressError);

  const { data: visibleQuestion, error: visibleQuestionError } =
    await student.client
      .from("study_questions")
      .select("id,prompt,options")
      .eq("id", questionId)
      .single();
  assert.ifError(visibleQuestionError);
  assert.equal(Number(visibleQuestion.id), questionId);
  passed(
    "student can access the synthetic, admin-reviewed exam-import fixture and has a recorded prior attempt",
  );

  const { sourceId, sourceUrl, title, sourceText, sourceSnapshot } =
    buildTutorSnapshot(question, answerRow);
  const message = "Explique por que a alternativa A é a correta.";
  const requestHash = digest(JSON.stringify({ questionId, message }));
  const answer = {
    text: "A alternativa A é sustentada pelo enunciado e pela justificativa registrada.",
    claims: [
      {
        text: "A Administração deve atuar conforme a lei.",
        evidence: [{ sourceId, quote: "A Administração atua conforme a lei." }],
      },
      {
        text: "A justificativa relaciona a resposta ao princípio da legalidade.",
        evidence: [{ sourceId, quote: "princípio da legalidade." }],
      },
    ],
    references: [{ sourceId, title, url: sourceUrl }],
    pedagogy: {
      steps: ["Leia o enunciado.", "Compare o enunciado com a justificativa."],
      alternatives: [
        { option: "A", analysis: "Corresponde ao texto registrado." },
        { option: "B", analysis: "Contraria os limites descritos no texto." },
      ],
      takeaway: "A justificativa deve sustentar a alternativa escolhida.",
      nextStep: "Resolva outra questão sobre o mesmo princípio.",
    },
  };

  const studentCandidateId = randomUUID();
  const ownCandidateId = randomUUID();
  await insertCandidate({
    id: studentCandidateId,
    questionId,
    createdBy: student.id,
    requestHash,
    sourceSnapshot,
    answer,
  });
  await insertCandidate({
    id: ownCandidateId,
    questionId,
    createdBy: admin.id,
    requestHash: digest(
      JSON.stringify({
        questionId,
        message: "candidato do próprio administrador",
      }),
    ),
    sourceSnapshot,
    answer: {
      ...answer,
      text: "Candidato de teste do próprio administrador, não revisável por ele.",
    },
  });
  passed(
    "immutable pending candidates created for student and administrator ownership cases",
  );

  const studentQueue = await callFunction(student, "radar-ai-claim-review", {
    mode: "list_pending",
  });
  assert.equal(
    studentQueue.status,
    403,
    "A student must not open the administrative review queue.",
  );
  const directCandidateRead = await student.client
    .from("radar_ai_tutor_candidates")
    .select("id")
    .limit(1);
  assert.ok(
    directCandidateRead.error,
    "A student must not read candidate rows directly.",
  );
  const directEventRead = await student.client
    .from("radar_ai_tutor_claim_review_events")
    .select("id")
    .limit(1);
  assert.ok(
    directEventRead.error,
    "A student must not read review events directly.",
  );
  passed(
    "student is denied the review function and direct candidate/event table access",
  );

  const ownReviewAttempt = await callFunction(admin, "radar-ai-claim-review", {
    mode: "review_claim",
    candidateId: ownCandidateId,
    claimIndex: 0,
    decision: "supported",
    rationale: "",
  });
  assert.equal(
    ownReviewAttempt.status,
    403,
    "An administrator must not review their own candidate.",
  );

  const queue = await callFunction(admin, "radar-ai-claim-review", {
    mode: "list_pending",
  });
  assert.equal(queue.status, 200);
  assert.ok(Array.isArray(queue.payload.candidates));
  assert.ok(
    queue.payload.candidates.some(
      (candidate) => candidate.id === studentCandidateId,
    ),
  );
  assert.ok(
    !queue.payload.candidates.some(
      (candidate) => candidate.id === ownCandidateId,
    ),
  );
  passed(
    "admin queue authenticates the administrator, lists the student's candidate and excludes the admin's own candidate",
  );

  const studentReviewAttempt = await callFunction(
    student,
    "radar-ai-claim-review",
    {
      mode: "review_claim",
      candidateId: studentCandidateId,
      claimIndex: 0,
      decision: "supported",
      rationale: "",
    },
  );
  assert.equal(
    studentReviewAttempt.status,
    403,
    "A non-admin must not record review decisions.",
  );
  passed("non-admin is denied the review-decision endpoint");

  const firstDecision = await callFunction(admin, "radar-ai-claim-review", {
    mode: "review_claim",
    candidateId: studentCandidateId,
    claimIndex: 0,
    decision: "supported",
    rationale: "",
  });
  assert.equal(firstDecision.status, 200);
  assert.equal(
    firstDecision.payload.result?.status,
    "pending",
    "One supported claim must leave a multi-claim candidate pending.",
  );

  const secondDecision = await callFunction(admin, "radar-ai-claim-review", {
    mode: "review_claim",
    candidateId: studentCandidateId,
    claimIndex: 1,
    decision: "supported",
    rationale: "",
  });
  assert.equal(secondDecision.status, 200);
  assert.equal(
    secondDecision.payload.result?.status,
    "approved",
    "All supported claims should approve the candidate.",
  );

  const { data: events, error: eventReadError } = await service
    .from("radar_ai_tutor_claim_review_events")
    .select("candidate_id,claim_index,decision,reviewer_id,decision_version")
    .eq("candidate_id", studentCandidateId)
    .order("claim_index", { ascending: true });
  assert.ifError(eventReadError);
  assert.equal(events.length, 2);
  assert.ok(events.every((event) => event.reviewer_id === admin.id));
  assert.deepEqual(
    events.map((event) => event.decision),
    ["supported", "supported"],
  );
  assert.deepEqual(
    events.map((event) => Number(event.decision_version)),
    [1, 1],
  );
  passed(
    "two per-claim administrator decisions are appended with the administrator's authenticated identity",
  );

  const { data: finalized, error: finalizedError } = await service
    .from("radar_ai_tutor_candidates")
    .select("status,created_by,answer")
    .eq("id", studentCandidateId)
    .single();
  assert.ifError(finalizedError);
  assert.equal(finalized.status, "approved");
  assert.equal(finalized.created_by, student.id);

  const delivered = await callFunction(student, "radar-ai-tutor", {
    questionId,
    message,
    history: [],
  });
  assert.equal(delivered.status, 200, JSON.stringify(delivered.payload));
  assert.equal(delivered.payload.status, "approved");
  assert.deepEqual(delivered.payload.answer, answer);
  assert.equal(delivered.payload.source?.url, sourceUrl);
  passed(
    "only the original student receives the approved answer through the real tutor Edge Function",
  );

  const observerDelivery = await callFunction(observer, "radar-ai-tutor", {
    questionId,
    message,
    history: [],
  });
  assert.equal(observerDelivery.status, 403);
  assert.notEqual(observerDelivery.payload?.answer?.text, answer.text);
  passed(
    "a different student without their own prior attempt cannot retrieve the approved answer",
  );

  process.stdout.write(
    "PASS · Two-account Edge Function homologation completed on disposable local Supabase.\n",
  );
  process.stdout.write(
    "INFO · No hosted Supabase project, production account, Gemini API or production data was used.\n",
  );
}

main().catch((error) => {
  console.error("Radar AI two-account homologation failed:", error);
  process.exitCode = 1;
});

const REQUEST_EVENT = "editalradar:native-study-request";
const MAX_QUESTION_IDS = 80;
const MAX_RESPONSE_CHARS = 32_000;
const QUESTION_COLUMNS = [
  "id",
  "discipline",
  "topic",
  "difficulty",
  "board",
  "exam_name",
  "exam_year",
  "prompt",
  "options",
  "source_url",
  "rights_holder",
  "license_status",
  "license_proof_url",
  "rights_basis",
  "source_document_sha256",
  "source_page",
  "source_question_number",
  "source_fingerprint",
  "source_page_image_path",
  "origin",
  "review_status",
].join(", ");

function isPositiveSafeInteger(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isUuid(value) {
  if (typeof value !== "string" || !/^[0-9a-f-]{36}$/i.test(value)) {
    return false;
  }
  const segments = value.split("-");
  return (
    segments.map((segment) => segment.length).join("-") === "8-4-4-4-12" &&
    /^[1-8]/i.test(segments[2]) &&
    /^[89ab]/i.test(segments[3])
  );
}

function sendResponse(windowObject, requestId, ok, data, error) {
  const response = {
    action: "study_response",
    requestId,
    ok,
    ...(ok
      ? { data }
      : {
          error: String(error || "Operação de estudo indisponível.").slice(
            0,
            240,
          ),
        }),
  };
  const serialized = JSON.stringify(response);
  if (serialized.length > MAX_RESPONSE_CHARS) {
    windowObject.EditalRadarNative.postMessage(
      JSON.stringify({
        action: "study_response",
        requestId,
        ok: false,
        error: "Resposta excede o limite permitido.",
      }),
    );
    return;
  }
  windowObject.EditalRadarNative.postMessage(serialized);
}

async function getQuestion(authClient, payload) {
  const questionId = payload?.questionId;
  if (!isPositiveSafeInteger(questionId)) {
    throw new Error("Identificador de questão inválido.");
  }
  const { data, error } = await authClient
    .from("study_questions")
    .select(QUESTION_COLUMNS)
    .eq("id", questionId)
    .eq("published", true)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;

  // Students receive a short-lived URL only for an approved official page.
  // Storage RLS remains authoritative; pending/auto-approved items stay private.
  const imagePath = data.source_page_image_path;
  const documentHash = data.source_document_sha256;
  const pageNumber = data.source_page;
  const expectedImagePath =
    typeof documentHash === "string" &&
    /^[a-f0-9]{64}$/.test(documentHash) &&
    Number.isSafeInteger(pageNumber) &&
    pageNumber > 0
      ? `${documentHash}/page-${String(pageNumber).padStart(4, "0")}.jpg`
      : null;
  if (
    data.origin === "exam_import" &&
    data.review_status === "admin_approved" &&
    typeof imagePath === "string" &&
    imagePath === expectedImagePath &&
    typeof authClient.storage?.from === "function"
  ) {
    try {
      const { data: signedImage, error: imageError } = await authClient.storage
        .from("official-exam-question-images")
        .createSignedUrl(imagePath, 300);
      if (!imageError && typeof signedImage?.signedUrl === "string") {
        data.source_page_image_url = signedImage.signedUrl;
      }
    } catch {
      // An unavailable image must not make the text question unavailable.
    }
  }
  return data;
}

async function beginAnswerAttempts(authClient, payload) {
  const ids = payload?.questionIds;
  if (
    !Array.isArray(ids) ||
    ids.length < 1 ||
    ids.length > MAX_QUESTION_IDS ||
    ids.some((id) => !isPositiveSafeInteger(id))
  ) {
    throw new Error("Lista de questões inválida.");
  }
  const questionIds = [...new Set(ids)];
  const { data, error } = await authClient.rpc(
    "begin_study_question_answer_attempts",
    { p_question_ids: questionIds },
  );
  if (error) throw error;
  const attempts = Array.isArray(data?.attempts) ? data.attempts : [];
  return {
    attempts: attempts
      .filter(
        (item) =>
          questionIds.includes(item?.question_id) && isUuid(item?.attempt_id),
      )
      .map((item) => ({
        questionId: item.question_id,
        attemptId: item.attempt_id,
      })),
  };
}

function recordAnswerProgress(payload, windowObject) {
  const questionId = payload?.questionId;
  const selectedOptionId = payload?.selectedOptionId;
  const correct = payload?.correct;
  const attemptId = payload?.attemptId;
  const origin = payload?.origin;
  if (!isPositiveSafeInteger(questionId)) {
    throw new Error("Identificador de questão inválido.");
  }
  if (
    typeof selectedOptionId !== "string" ||
    !selectedOptionId.trim() ||
    selectedOptionId.length > 64
  ) {
    throw new Error("Alternativa selecionada inválida.");
  }
  if (typeof correct !== "boolean" || !isUuid(attemptId)) {
    throw new Error("Resultado de tentativa inválido.");
  }
  if (!["exam_import", "ai_generated", "licensed"].includes(origin)) {
    throw new Error("Origem da questão inválida.");
  }
  windowObject.dispatchEvent(
    new windowObject.CustomEvent("editalradar:native-study-progress", {
      detail: { questionId, selectedOptionId, correct, attemptId, origin },
    }),
  );
  return { accepted: true };
}

async function checkAnswer(authClient, payload) {
  const questionId = payload?.questionId;
  const selectedAnswer = payload?.selectedOptionId;
  const attemptId = payload?.attemptId;
  if (!isPositiveSafeInteger(questionId)) {
    throw new Error("Identificador de questão inválido.");
  }
  if (
    typeof selectedAnswer !== "string" ||
    !selectedAnswer.trim() ||
    selectedAnswer.length > 64
  ) {
    throw new Error("Alternativa selecionada inválida.");
  }
  if (!isUuid(attemptId)) {
    throw new Error("Tentativa emitida pelo servidor inválida.");
  }
  const { data, error } = await authClient.rpc("check_study_question_answer", {
    p_question_id: questionId,
    p_selected_answer: selectedAnswer,
    p_attempt_id: attemptId,
  });
  if (error) throw error;
  if (!data || typeof data.correct !== "boolean") {
    throw new Error("Resposta de correção inválida.");
  }
  return {
    correct: data.correct,
    explanation: typeof data.explanation === "string" ? data.explanation : "",
    replayed: data.replayed === true,
  };
}

export function installAndroidStudyBridge({
  authClient,
  windowObject = typeof window === "undefined" ? null : window,
} = {}) {
  if (
    !windowObject?.addEventListener ||
    !authClient?.from ||
    !authClient?.rpc
  ) {
    return () => {};
  }

  const handleRequest = async (event) => {
    const detail = event?.detail;
    const requestId = detail?.requestId;
    const action = detail?.action;
    const payload =
      detail?.payload && typeof detail.payload === "object"
        ? detail.payload
        : {};
    if (
      typeof requestId !== "string" ||
      !/^[a-zA-Z0-9-]{1,64}$/.test(requestId)
    ) {
      return;
    }

    try {
      let data;
      if (action === "get_question") {
        data = await getQuestion(authClient, payload);
      } else if (action === "begin_answer_attempts") {
        data = await beginAnswerAttempts(authClient, payload);
      } else if (action === "check_answer") {
        data = await checkAnswer(authClient, payload);
      } else if (action === "record_answer_progress") {
        data = recordAnswerProgress(payload, windowObject);
      } else {
        throw new Error("Operação de estudo não permitida.");
      }
      sendResponse(windowObject, requestId, true, data);
    } catch (error) {
      sendResponse(
        windowObject,
        requestId,
        false,
        null,
        error?.message || error,
      );
    }
  };

  windowObject.addEventListener(REQUEST_EVENT, handleRequest);
  return () => windowObject.removeEventListener(REQUEST_EVENT, handleRequest);
}

export const androidStudyBridgeProtocol = Object.freeze({
  requestEvent: REQUEST_EVENT,
  questionColumns: QUESTION_COLUMNS,
  maxQuestionIds: MAX_QUESTION_IDS,
});

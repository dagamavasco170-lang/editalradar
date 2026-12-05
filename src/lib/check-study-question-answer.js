const ATTEMPT_ID_PATTERN = new RegExp(
  "^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
  "i",
);

function normalizeExplanation(value) {
  return typeof value === "string" ? value : "";
}

export async function checkDatabaseStudyQuestionAnswer(
  authClient,
  questionId,
  selectedAnswer,
) {
  if (!authClient?.rpc) {
    throw new Error("Serviço de correção indisponível.");
  }

  const normalizedQuestionId = Number(questionId);
  if (
    !Number.isSafeInteger(normalizedQuestionId) ||
    normalizedQuestionId <= 0
  ) {
    throw new Error("Identificador de questão inválido.");
  }

  if (typeof selectedAnswer !== "string" || !selectedAnswer.trim()) {
    throw new Error("Selecione uma alternativa válida.");
  }

  const { data: attemptData, error: attemptError } = await authClient.rpc(
    "begin_study_question_answer_attempts",
    { p_question_ids: [normalizedQuestionId] },
  );
  if (attemptError) throw attemptError;

  const attempts = Array.isArray(attemptData?.attempts)
    ? attemptData.attempts
    : [];
  const attempt = attempts.find(
    (item) => Number(item?.question_id) === normalizedQuestionId,
  );

  if (
    typeof attempt?.attempt_id !== "string" ||
    !ATTEMPT_ID_PATTERN.test(attempt.attempt_id)
  ) {
    throw new Error(
      "O servidor não emitiu uma tentativa válida para esta questão.",
    );
  }

  const { data, error } = await authClient.rpc(
    "check_study_question_answer",
    {
      p_question_id: normalizedQuestionId,
      p_selected_answer: selectedAnswer,
      p_attempt_id: attempt.attempt_id,
    },
  );
  if (error) throw error;

  if (!data || typeof data.correct !== "boolean") {
    throw new Error("Gabarito indisponível para esta questão.");
  }

  return {
    correct: data.correct,
    explanation: normalizeExplanation(data.explanation),
    replayed: data.replayed === true,
  };
}

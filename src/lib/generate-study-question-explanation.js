export async function generateStudyQuestionExplanation(
  authClient,
  questionId,
  attemptId,
) {
  if (!authClient?.functions?.invoke) {
    throw new Error("Serviço de explicações por IA indisponível.");
  }
  const normalizedQuestionId = Number(questionId);
  if (
    !Number.isSafeInteger(normalizedQuestionId) ||
    normalizedQuestionId <= 0
  ) {
    throw new Error("Identificador de questão inválido.");
  }
  if (typeof attemptId !== "string" || !/^[0-9a-f-]{36}$/i.test(attemptId)) {
    throw new Error("Tentativa de correção inválida.");
  }
  const { data, error } = await authClient.functions.invoke(
    "study-question-explanation",
    { body: { questionId: normalizedQuestionId, attemptId } },
  );
  if (error) throw error;
  const value = data?.explanation;
  if (
    data?.generated !== true ||
    !value ||
    typeof value.summary !== "string" ||
    typeof value.concept !== "string" ||
    typeof value.reasoning !== "string" ||
    !Array.isArray(value.alternatives) ||
    typeof value.takeaway !== "string"
  ) {
    throw new Error(
      data?.error || "A explicação gerada não passou na validação.",
    );
  }
  return value;
}

export function formatStudyQuestionExplanation(value) {
  const sections = [
    value.summary,
    "Conceito cobrado\n" + value.concept,
    "Como resolver\n" + value.reasoning,
    "Análise das alternativas\n" +
      value.alternatives
        .map((item) => item.id + ") " + item.explanation)
        .join("\n"),
    "Para memorizar\n" + value.takeaway,
  ];
  if (value.caveat?.trim()) sections.push("Atenção\n" + value.caveat.trim());
  return sections.join("\n\n");
}

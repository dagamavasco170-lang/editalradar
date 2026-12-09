export function resolveTeacherRecoveryExplanation({
  question = {},
  answerFeedback = null,
} = {}) {
  if (answerFeedback?.generatedExplanation === true) {
    return String(answerFeedback.explanation || "").trim();
  }
  if (!question.databaseId) {
    return String(question.explanation || "").trim();
  }
  return "";
}

const normalize = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const genericTopicLabels = new Set([
  "provas anteriores",
  "questoes anteriores",
  "questoes",
  "provas",
]);

const topicLabel = (question) => {
  const topic = String(question.topic || "").trim();
  if (topic && !genericTopicLabels.has(normalize(topic))) return topic;
  return String(question.discipline || "assunto da questão").trim();
};

const commandTerms = new Set([
  "incorreta",
  "incorreto",
  "exceto",
  "nao",
  "nunca",
  "apenas",
  "somente",
  "correta",
  "correto",
  "certo",
  "errado",
  "falsa",
  "falso",
  "verdadeira",
  "verdadeiro",
  "sempre",
  "salvo",
]);

export function buildMisconceptionDiagnosis({
  question = {},
  selectedAnswer,
  explanation = "",
} = {}) {
  const options = Array.isArray(question.options) ? question.options : [];
  const chosen = options.find(
    (option) => String(option[1]) === String(selectedAnswer),
  );
  const chosenText = chosen?.[0] || "Alternativa selecionada";
  const topic = topicLabel(question);
  const promptTerms = String(question.prompt || "").match(/\p{L}{4,}/gu) || [];
  const commandClues = [
    ...new Set(
      promptTerms.map(normalize).filter((term) => commandTerms.has(term)),
    ),
  ].slice(0, 2);
  const clue = [...commandClues, topic.toLocaleLowerCase("pt-BR")].join(", ");
  const explanationText = String(
    explanation || question.explanation || "",
  ).trim();

  return {
    selectedLabel: chosenText,
    observed: true,
    topic,
    clue: clue || "o comando e o conceito central do enunciado",
    explanation: explanationText,
    lesson:
      explanationText ||
      "A questão ainda não possui uma explicação validada. Releia o enunciado, localize a regra central no material oficial e compare com a alternativa escolhida.",
    reflection:
      normalize(chosenText).length > 0
        ? "Por que a alternativa escolhida parecia correta? Qual palavra do enunciado mudaria sua decisão?"
        : "Qual regra central sustenta a resposta e como ela se aplica ao enunciado?",
    verification:
      "Resolva uma nova questão do mesmo assunto sem consultar a explicação. Se conseguir justificar a resposta, avance; se não, retome a fonte.",
  };
}

export function buildTeacherRecoveryPlan({
  question,
  selectedAnswer,
  explanation = "",
  diagnosis = null,
  confusionPattern = null,
} = {}) {
  if (!question || !selectedAnswer) return null;

  const prompt = normalize(question.prompt);
  const normalizedExplanation = normalize(
    explanation || question.explanation || "",
  );
  const topic = topicLabel(question);
  const history =
    confusionPattern && Number(confusionPattern.attempts) > 0
      ? `${confusionPattern.wrong || 0} erro(s) em ${confusionPattern.attempts} tentativa(s); ${confusionPattern.accuracy ?? 0}% de acerto`
      : "histórico ainda insuficiente para identificar um padrão recorrente";

  let errorType = "causa não identificada";
  let diagnosisText =
    "A resposta não corresponde ao gabarito, mas os dados disponíveis não permitem determinar a causa do erro. Compare o comando, a alternativa escolhida e a justificativa validada antes de concluir qual conceito precisa ser revisto.";

  if (
    ["exceto", "incorreta", "errada", "nao", "nunca", "somente", "apenas"].some(
      (term) => prompt.includes(term),
    )
  ) {
    errorType = "leitura do comando ou de uma exceção";
    diagnosisText =
      "Confira se o comando pede uma afirmação correta, incorreta, uma exceção ou um limite. Palavras restritivas podem inverter o sentido da questão.";
  } else if (
    ["todas", "nenhuma"].some((term) =>
      normalize(selectedAnswer).includes(term),
    ) ||
    ["alternativa", "distincao", "diferenca"].some((term) =>
      normalizedExplanation.includes(term),
    )
  ) {
    errorType = "confusão entre conceitos ou alternativas";
    diagnosisText =
      "Compare os conceitos envolvidos e procure a característica que diferencia a alternativa escolhida da resposta correta.";
  }

  if (diagnosis?.clue) {
    diagnosisText += ` Pista desta questão: ${diagnosis.clue}.`;
  }

  const steps = [
    {
      title: "Diagnóstico provável",
      detail: diagnosisText,
    },
    {
      title: "Reconstrua a regra",
      detail:
        explanation ||
        question.explanation ||
        `Sem explicação cadastrada, consulte uma fonte confiável sobre ${topic} e registre a regra em uma frase.`,
    },
    {
      title: "Recupere sem olhar",
      detail: `Feche a explicação e diga com suas palavras o que ${topic} significa, quando se aplica e qual exceção deve observar.`,
    },
    {
      title: "Pratique com transferência",
      detail:
        "Resolva 3 questões diferentes do mesmo tema. Justifique a escolha antes de conferir o gabarito; se repetir o erro, volte à regra e use um exemplo novo.",
    },
  ];

  return {
    topic,
    errorType,
    diagnosis: diagnosisText,
    history,
    steps,
    confidence:
      "heurística didática; não é uma avaliação definitiva da causa do erro",
  };
}

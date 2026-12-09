/**
 * Deterministic teacher-style recovery guidance.
 * It organizes available evidence; it does not pretend to infer a student's mind.
 */
const normalize = (value) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const includesAny = (text, terms) => terms.some((term) => text.includes(term));

export function buildTeacherRecoveryPlan({ question, selectedAnswer, explanation = "", diagnosis = null, confusionPattern = null } = {}) {
  if (!question || !selectedAnswer) return null;
  const prompt = normalize(question.prompt);
  const normalizedExplanation = normalize(explanation || question.explanation || "");
  const topic = question.topic || question.discipline || "este assunto";
  const history = confusionPattern && Number(confusionPattern.attempts) > 0
    ? `${confusionPattern.wrong || 0} erro(s) em ${confusionPattern.attempts} tentativa(s); ${confusionPattern.accuracy ?? 0}% de acerto`
    : "histórico ainda insuficiente para identificar um padrão recorrente";
  let errorType = "lacuna de compreensão";
  let diagnosisText = "A resposta não corresponde ao gabarito. Use o enunciado e a explicação para localizar a regra decisiva, em vez de memorizar a letra.";
  if (includesAny(prompt, ["exceto", "incorreta", "errada", "nao", "nunca", "somente", "apenas"])) {
    errorType = "leitura do comando ou de uma exceção";
    diagnosisText = "Confira se o comando pede uma afirmação correta, incorreta, uma exceção ou um limite. Palavras restritivas podem inverter o sentido da questão.";
  } else if (includesAny(normalize(selectedAnswer), ["todas", "nenhuma"]) || includesAny(normalizedExplanation, ["alternativa", "distincao", "diferenca"])) {
    errorType = "confusão entre conceitos ou alternativas";
    diagnosisText = "Compare os conceitos envolvidos e procure a característica que diferencia a alternativa escolhida da resposta correta.";
  }
  if (diagnosis?.clue) diagnosisText += ` Pista desta questão: ${diagnosis.clue}.`;
  const steps = [
    { title: "Diagnóstico provável", detail: diagnosisText },
    { title: "Reconstrua a regra", detail: explanation || question.explanation || `Sem explicação cadastrada, consulte uma fonte confiável sobre ${topic} e registre a regra em uma frase.` },
    { title: "Recupere sem olhar", detail: `Feche a explicação e diga com suas palavras o que ${topic} significa, quando se aplica e qual exceção deve observar.` },
    { title: "Pratique com transferência", detail: "Resolva 3 questões diferentes do mesmo tema. Justifique a escolha antes de conferir o gabarito; se repetir o erro, volte à regra e use um exemplo novo." },
  ];
  return { topic, errorType, diagnosis: diagnosisText, history, steps, confidence: "heurística didática; não é uma avaliação definitiva da causa do erro" };
}


/**
 * Only a generated, validated explanation or a local authored explanation may
 * ground recovery teaching. Error/status messages are never learning content.
 */
export function resolveTeacherRecoveryExplanation({ question = {}, answerFeedback = null } = {}) {
  const generated = answerFeedback?.generatedExplanation === true
    ? String(answerFeedback.explanation || "").trim()
    : "";
  if (generated) return generated;
  if (!question.databaseId) return String(question.explanation || "").trim();
  return "";
}

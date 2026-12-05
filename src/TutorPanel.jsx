import React, { useEffect, useRef, useState } from "react";

const toHistory = (messages) =>
  messages.slice(-6).map((message) => ({
    role: message.role,
    content: message.content,
  }));

const ALTERNATIVE_EXPLANATION_PROMPT =
  "Explique cada alternativa desta questão, uma por uma. Para cada ID de alternativa, informe se está correta ou incorreta e justifique com base exclusiva no enunciado, nas alternativas, no gabarito e na justificativa cadastrada. Use exatamente o ID de cada alternativa, não omita nem repita nenhuma. Se a justificativa disponível não permitir explicar uma opção, declare essa limitação sem inventar fundamento.";

const terminalReviewMessages = {
  rejected:
    "A revisão encontrou uma afirmação contradita pela fonte. A explicação não foi liberada. Envie uma nova dúvida para solicitar outra análise.",
  insufficient_evidence:
    "As fontes disponíveis não foram suficientes para sustentar todas as afirmações. A explicação não foi liberada.",
  specialist_review_required:
    "Esta explicação exige revisão especializada. Ela permanece indisponível até que a análise adequada seja concluída.",
  invalidated:
    "A fonte ou o conteúdo da questão mudou desde a revisão. Esta resposta foi invalidada e não será exibida. Envie uma nova dúvida para iniciar outra análise.",
};

async function invokeTutor(authClient, body) {
  const { data, error } = await authClient.functions.invoke("radar-ai-tutor", {
    body,
  });
  if (!error) return data;

  const response = error.context;
  let payload = null;
  if (response && typeof response.clone === "function") {
    try {
      payload = await response.clone().json();
    } catch {
      /* Non-JSON error response. */
    }
  }
  if (payload && typeof payload === "object") {
    return { ...payload, httpStatus: Number(response.status || 0) };
  }
  const cause = new Error(
    error.message || "Não foi possível consultar o Professor IA.",
  );
  cause.httpStatus = Number(response?.status || 0);
  throw cause;
}

export default function TutorPanel({
  authClient,
  userId,
  question,
  hasAttempt = false,
  autoExplain = false,
}) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const pendingReviewIdRef = useRef(0);
  const contextKey =
    String(userId || "") + ":" + String(question?.databaseId ?? "");
  const contextRef = useRef({ key: contextKey, version: 0 });
  if (contextRef.current.key !== contextKey) {
    contextRef.current = {
      key: contextKey,
      version: contextRef.current.version + 1,
    };
  }

  useEffect(() => {
    setMessages([]);
    setDraft("");
    setError("");
    setPending(false);
  }, [question?.databaseId, userId]);

  const send = async (event, messageOverride) => {
    event.preventDefault();
    const message = String(messageOverride ?? draft).trim();
    if (!message || pending) return;
    if (!authClient || !userId) {
      setError("Entre na sua conta para usar o Professor IA.");
      return;
    }
    if (
      !question?.databaseId ||
      !Number.isSafeInteger(Number(question.databaseId))
    ) {
      setError(
        "Selecione uma questão publicada do banco licenciado ou de prova importada para iniciar uma explicação fundamentada.",
      );
      return;
    }
    if (!hasAttempt) {
      setError(
        "Responda e confira esta questão antes de pedir uma explicação ao Professor IA.",
      );
      return;
    }

    const contextVersion = contextRef.current.version;
    const history = toHistory(messages);
    setMessages((current) => [...current, { role: "user", content: message }]);
    setDraft("");
    setPending(true);
    setError("");

    try {
      const data = await invokeTutor(authClient, {
        questionId: Number(question.databaseId),
        message,
        history,
      });
      if (contextRef.current.version !== contextVersion) return;
      if (data?.status === "pending-human-review") {
        setMessages((current) => [
          ...current,
          {
            role: "assistant",
            content:
              data.message ||
              "Sua explicação está aguardando revisão humana. Ela só será exibida após a aprovação de todas as afirmações.",
            pendingReview: true,
            pendingQuestion: message,
            pendingReviewId: ++pendingReviewIdRef.current,
            source: data.source,
            limitations: data.limitations || [],
          },
        ]);
        return;
      }
      if (data?.status !== "approved" || !data?.answer) {
        throw new Error(
          data?.error || "A resposta ainda não foi aprovada para entrega.",
        );
      }
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          content: data.answer.text,
          answer: data.answer,
          source: data.source,
          limitations: data.limitations || [],
        },
      ]);
    } catch (cause) {
      if (contextRef.current.version !== contextVersion) return;
      setError(cause?.message || "Não foi possível consultar o Professor IA.");
    } finally {
      if (contextRef.current.version === contextVersion) setPending(false);
    }
  };

  const autoExplainKeyRef = useRef("");
  useEffect(() => {
    if (
      !autoExplain ||
      !authClient ||
      !userId ||
      !question?.databaseId ||
      !hasAttempt
    )
      return;
    if (autoExplainKeyRef.current === contextKey) return;
    autoExplainKeyRef.current = contextKey;
    void send({ preventDefault() {} }, ALTERNATIVE_EXPLANATION_PROMPT);
  }, [
    autoExplain,
    authClient,
    contextKey,
    hasAttempt,
    question?.databaseId,
    userId,
  ]);

  const checkPending = async (pendingQuestion, pendingReviewId) => {
    if (!authClient || !userId || pending) return;
    const contextVersion = contextRef.current.version;
    const retirePending = (content, reviewStatus) => {
      setMessages((current) =>
        current.map((item) =>
          item.pendingReviewId === pendingReviewId
            ? { ...item, content, pendingReview: false, reviewStatus }
            : item,
        ),
      );
    };

    setPending(true);
    setError("");
    try {
      const data = await invokeTutor(authClient, {
        questionId: Number(question.databaseId),
        message: pendingQuestion,
        history: toHistory(messages),
      });
      if (contextRef.current.version !== contextVersion) return;
      if (data?.status === "approved" && data?.answer) {
        setMessages((current) =>
          current.map((item) =>
            item.pendingReviewId === pendingReviewId
              ? {
                  ...item,
                  content: data.answer.text,
                  pendingReview: false,
                  pendingQuestion: undefined,
                  pendingReviewId: undefined,
                  answer: data.answer,
                  source: data.source,
                  limitations: data.limitations || [],
                }
              : item,
          ),
        );
        return;
      }
      if (data?.status === "pending-human-review") {
        setError("A explicação ainda está aguardando revisão humana.");
        return;
      }
      if (terminalReviewMessages[data?.status]) {
        retirePending(terminalReviewMessages[data.status], data.status);
        return;
      }
      if ([404, 409].includes(data?.httpStatus)) {
        retirePending(
          "A publicação, os direitos ou a proveniência da questão não puderam mais ser confirmados. Esta explicação foi bloqueada e não será exibida.",
          "unavailable",
        );
        return;
      }
      throw new Error(
        data?.error || "A solicitação não foi aprovada para entrega.",
      );
    } catch (cause) {
      if (contextRef.current.version !== contextVersion) return;
      if ([404, 409].includes(cause?.httpStatus)) {
        retirePending(
          "A publicação, os direitos ou a proveniência da questão não puderam mais ser confirmados. Esta explicação foi bloqueada e não será exibida.",
          "unavailable",
        );
        return;
      }
      setError(cause?.message || "Não foi possível verificar a revisão.");
    } finally {
      if (contextRef.current.version === contextVersion) setPending(false);
    }
  };

  return (
    <section className="panel radar-tutor-panel" aria-label="Professor IA">
      <div className="panel-head">
        <div>
          <div className="eyebrow">PROFESSOR IA · RESPOSTAS COM FONTE</div>
          <h2>Estude esta questão com o Professor IA</h2>
        </div>
        <span className="radar-tutor-status">Evidências obrigatórias</span>
      </div>
      {question ? (
        <div className="radar-tutor-question">
          <strong>
            {question.discipline} · {question.topic}
          </strong>
          <p>{question.prompt}</p>
          <small>
            {question.board || "Banca não informada"} ·{" "}
            {question.examName || "Prova cadastrada"} {question.examYear || ""}
          </small>
        </div>
      ) : (
        <p className="radar-tutor-notice">
          Escolha uma questão na seção Questões para começar.
        </p>
      )}
      {!userId && (
        <p className="radar-tutor-notice" role="status">
          Entre na sua conta para consultar o tutor.
        </p>
      )}
      {question && !question.databaseId && (
        <p className="radar-tutor-notice" role="status">
          O tutor fundamentado está disponível para questões publicadas no banco
          licenciado ou importadas com registro de fonte. Questões locais de
          demonstração não são enviadas ao modelo.
        </p>
      )}
      {question?.databaseId && !hasAttempt && (
        <p className="radar-tutor-notice" role="status">
          Responda e confira esta questão na seção Questões antes de pedir a
          explicação. Assim, o Professor IA não revela o gabarito antes da sua
          tentativa.
        </p>
      )}
      <div
        className="radar-tutor-messages"
        aria-live="polite"
        aria-label="Conversa com o Professor IA"
      >
        {messages.length === 0 && (
          <p className="radar-tutor-empty">
            Pergunte por que uma alternativa está correta, qual conceito está
            sendo cobrado ou como evitar a pegadinha. O tutor só entrega a
            explicação depois que um administrador confirma que todas as
            afirmações são sustentadas pelas fontes.
          </p>
        )}
        {messages.map((message, index) => (
          <article
            className={"radar-tutor-message " + message.role}
            key={message.pendingReviewId || index}
          >
            <strong>{message.role === "user" ? "Você" : "Professor IA"}</strong>
            <p>{message.content}</p>
            {message.pendingReview && (
              <button
                type="button"
                className="detail-btn"
                disabled={pending}
                onClick={() =>
                  void checkPending(
                    message.pendingQuestion,
                    message.pendingReviewId,
                  )
                }
              >
                {pending
                  ? "Verificando…"
                  : "Verificar se a explicação foi aprovada"}
              </button>
            )}
            {message.reviewStatus && (
              <small className="radar-tutor-limitation">
                Estado da revisão:{" "}
                {message.reviewStatus === "invalidated"
                  ? "invalidada por alteração da fonte"
                  : message.reviewStatus}
                .
              </small>
            )}
            {message.answer && (
              <>
                {message.answer.pedagogy?.steps?.length > 0 && (
                  <div className="radar-tutor-detail">
                    <strong>Resolução passo a passo</strong>
                    <ol>
                      {message.answer.pedagogy.steps.map((step, stepIndex) => (
                        <li key={stepIndex}>{step}</li>
                      ))}
                    </ol>
                  </div>
                )}
                {message.answer.pedagogy?.alternatives?.length > 0 && (
                  <div className="radar-tutor-detail">
                    <strong>Análise das alternativas</strong>
                    <ul>
                      {message.answer.pedagogy.alternatives.map(
                        (item, itemIndex) => (
                          <li key={itemIndex}>
                            <b>{item.option}.</b> {item.analysis}
                          </li>
                        ),
                      )}
                    </ul>
                  </div>
                )}
                {message.answer.claims?.length > 0 && (
                  <details className="radar-tutor-evidence">
                    <summary>Ver afirmações e trechos de evidência</summary>
                    {message.answer.claims.map((claim, claimIndex) => (
                      <div key={claimIndex}>
                        <p>{claim.text}</p>
                        {claim.evidence?.map((evidence, evidenceIndex) => (
                          <blockquote key={evidenceIndex}>
                            “{evidence.quote}”
                          </blockquote>
                        ))}
                      </div>
                    ))}
                  </details>
                )}
                {message.answer.pedagogy?.takeaway && (
                  <p className="radar-tutor-takeaway">
                    <strong>Para guardar:</strong>{" "}
                    {message.answer.pedagogy.takeaway}
                  </p>
                )}
                {message.answer.pedagogy?.nextStep && (
                  <p className="radar-tutor-next">
                    <strong>Próximo passo:</strong>{" "}
                    {message.answer.pedagogy.nextStep}
                  </p>
                )}
                {message.source?.url && (
                  <a
                    href={message.source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Fonte registrada: {message.source.title} ↗
                  </a>
                )}
                {message.limitations?.map((limitation, limitationIndex) => (
                  <small
                    className="radar-tutor-limitation"
                    key={limitationIndex}
                  >
                    {limitation}
                  </small>
                ))}
              </>
            )}
          </article>
        ))}
        {pending && (
          <p className="radar-tutor-pending" role="status">
            Analisando a questão e registrando para revisão humana…
          </p>
        )}
      </div>
      {error && (
        <p className="radar-tutor-error" role="alert">
          {error}
        </p>
      )}
      <form className="radar-tutor-form" onSubmit={send}>
        <label htmlFor="radar-tutor-prompt">Sua dúvida</label>
        <textarea
          id="radar-tutor-prompt"
          rows={3}
          maxLength={1500}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Ex.: explique por que a alternativa correta se aplica ao caso..."
          disabled={!userId || !question?.databaseId || !hasAttempt || pending}
        />
        <div className="radar-tutor-form-actions">
          <small>
            {draft.length}/1500 · O histórico não é salvo; uma resposta
            candidata fica retida até revisão humana.
          </small>
          <button
            className="primary-btn"
            type="submit"
            disabled={
              !draft.trim() ||
              !userId ||
              !question?.databaseId ||
              !hasAttempt ||
              pending
            }
          >
            {pending ? "Aguarde…" : "Perguntar ao professor"}
          </button>
        </div>
      </form>
    </section>
  );
}

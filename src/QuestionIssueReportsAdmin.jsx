import React, { useCallback, useEffect, useState } from "react";
import { isTrustedOfficialUrl } from "./lib/official-sources.js";

const ISSUE_LABELS = {
  incorrect_answer: "Gabarito incorreto",
  statement_error: "Erro no enunciado",
  missing_alternative: "Alternativa ausente ou incompleta",
  missing_image: "Imagem, tabela ou gráfico ausente",
  outdated_content: "Conteúdo desatualizado",
  other: "Outro problema",
};

export default function QuestionIssueReportsAdmin({ authClient, userId }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [notes, setNotes] = useState({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    if (!authClient || !userId) return;
    setLoading(true);
    setError("");
    try {
      const { data, error: queryError } = await authClient
        .from("study_question_issue_reports")
        .select(
          "id,question_id,reported_by,issue_type,description,created_at,study_questions(discipline,topic,board,exam_name,exam_year,prompt,source_url)",
        )
        .eq("status", "pending")
        .order("created_at", { ascending: true })
        .limit(100);
      if (queryError) throw queryError;
      setRows(Array.isArray(data) ? data : []);
    } catch {
      setError(
        "Não foi possível carregar a fila. Confirme se a migration foi aplicada e se a conta possui acesso administrativo.",
      );
    } finally {
      setLoading(false);
    }
  }, [authClient, userId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const review = async (row, status) => {
    if (!userId || busyId !== null) return;
    setBusyId(row.id);
    setError("");
    setNotice("");
    try {
      const { error: updateError } = await authClient
        .from("study_question_issue_reports")
        .update({
          status,
          admin_notes: String(notes[String(row.id)] || "")
            .trim()
            .slice(0, 1000),
          reviewed_by: userId,
          reviewed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", row.id)
        .eq("status", "pending");
      if (updateError) throw updateError;
      setRows((current) => current.filter((item) => item.id !== row.id));
      setNotice(
        status === "resolved"
          ? "Sinalização marcada como analisada."
          : "Sinalização descartada.",
      );
    } catch {
      setError(
        "Não foi possível registrar a revisão. Atualize a fila e tente novamente.",
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section
      className="panel admin-panel question-issue-reports-admin"
      aria-label="Revisão de sinalizações de questões"
    >
      <div className="admin-panel-heading">
        <div>
          <strong>Sinalizações de qualidade das questões</strong>
          <small>
            Relatos dos estudantes aguardando análise administrativa
          </small>
        </div>
        <span className="discovery-status-pill">
          {rows.length} pendente(s)
        </span>
      </div>
      <div className="question-issue-reports-toolbar">
        <button
          type="button"
          className="detail-btn"
          onClick={() => void refresh()}
          disabled={loading || busyId !== null}
        >
          {loading ? "Atualizando…" : "Atualizar fila"}
        </button>
      </div>
      {error && (
        <p className="auth-message error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="auth-message success" role="status">
          {notice}
        </p>
      )}
      {!loading && !rows.length && !error && (
        <p className="muted">Nenhuma sinalização aguardando revisão.</p>
      )}
      {rows.map((row) => {
        const question = row.study_questions || {};
        const sourceUrl = isTrustedOfficialUrl(question.source_url)
          ? question.source_url
          : null;

        return (
          <article className="question-ai-review-item" key={row.id}>
            <div className="question-ai-review-head">
              <strong>
                {question.discipline || "Disciplina não informada"} ·{" "}
                {question.topic || "Assunto não informado"}
              </strong>
              <span>
                {ISSUE_LABELS[row.issue_type] || "Outro problema"} ·{" "}
                {new Date(row.created_at).toLocaleString("pt-BR")}
              </span>
            </div>
            <small>
              {question.board || "Banca não informada"} ·{" "}
              {question.exam_name || "Questão"} ·{" "}
              {question.exam_year || "Ano não informado"} · ID {row.question_id}
            </small>
            <p>{question.prompt || "Enunciado indisponível"}</p>
            <blockquote>{row.description}</blockquote>
            <label>
              Observação administrativa (opcional)
              <textarea
                rows={2}
                maxLength={1000}
                value={notes[String(row.id)] || ""}
                onChange={(event) =>
                  setNotes((current) => ({
                    ...current,
                    [String(row.id)]: event.target.value,
                  }))
                }
                disabled={busyId === row.id}
              />
            </label>
            {sourceUrl && (
              <p>
                <a href={sourceUrl} target="_blank" rel="noopener noreferrer">
                  Consultar fonte da questão ↗
                </a>
              </p>
            )}
            <div className="question-issue-reports-actions">
              <button
                type="button"
                className="primary-btn"
                disabled={busyId !== null}
                onClick={() => void review(row, "resolved")}
              >
                {busyId === row.id
                  ? "Salvando…"
                  : "Marcar como analisada"}
              </button>
              <button
                type="button"
                className="detail-btn"
                disabled={busyId !== null}
                onClick={() => void review(row, "invalid")}
              >
                Descartar sinalização
              </button>
            </div>
          </article>
        );
      })}
    </section>
  );
}

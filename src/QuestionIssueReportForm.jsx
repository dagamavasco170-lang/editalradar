import React, { useState } from "react";

const ISSUE_TYPES = [
  ["incorrect_answer", "Gabarito incorreto"],
  ["statement_error", "Erro no enunciado"],
  ["missing_alternative", "Alternativa ausente ou incompleta"],
  ["missing_image", "Imagem, tabela ou gráfico ausente"],
  ["outdated_content", "Conteúdo desatualizado"],
  ["other", "Outro problema"]
];

export default function QuestionIssueReportForm({ authClient, userId, question }) {
  const [open, setOpen] = useState(false);
  const [issueType, setIssueType] = useState("incorrect_answer");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);

  if (!question?.databaseId) return null;

  const submit = async (event) => {
    event.preventDefault();
    if (!userId || !authClient || busy || submitted) return;
    const detail = description.trim();
    if (detail.length < 10 || detail.length > 1000) {
      setMessage("Descreva o problema com pelo menos 10 caracteres.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const { error } = await authClient.from("study_question_issue_reports").insert({
        question_id: question.databaseId,
        reported_by: userId,
        issue_type: issueType,
        description: detail
      });
      if (error) {
        if (error.code === "23505") {
          setMessage("Você já enviou este tipo de sinalização para esta questão. A equipe fará a revisão.");
          setSubmitted(true);
          return;
        }
        throw error;
      }
      setSubmitted(true);
      setMessage("Sinalização enviada. Obrigado por ajudar a melhorar o banco de questões.");
      setDescription("");
    } catch {
      setMessage("Não foi possível enviar a sinalização. Tente novamente mais tarde.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="question-issue-report" aria-label="Sinalizar problema nesta questão">
      <button type="button" className="detail-btn" onClick={() => { setOpen(value => !value); setMessage(""); }}>
        {open ? "Fechar sinalização" : "Sinalizar problema nesta questão"}
      </button>
      {open && (
        <form className="question-issue-report-form" onSubmit={submit}>
          {!userId && <p className="muted">Entre na sua conta para enviar uma sinalização.</p>}
          <label>Tipo de problema
            <select value={issueType} onChange={event => setIssueType(event.target.value)} disabled={busy || submitted}>
              {ISSUE_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>Descreva o que precisa ser corrigido
            <textarea value={description} onChange={event => setDescription(event.target.value)} rows={3} minLength={10} maxLength={1000} required disabled={!userId || busy || submitted} placeholder="Informe o trecho ou a informação que parece incorreta (10 a 1.000 caracteres)." />
          </label>
          <div className="question-issue-report-footer">
            <small>{description.trim().length}/1.000 caracteres · sua sinalização será analisada pela equipe</small>
            <button type="submit" className="primary-btn" disabled={!userId || busy || submitted || description.trim().length < 10}>
              {busy ? "Enviando…" : submitted ? "Sinalização registrada" : "Enviar sinalização"}
            </button>
          </div>
          {message && <p className="auth-message" role="status">{message}</p>}
        </form>
      )}
    </section>
  );
}

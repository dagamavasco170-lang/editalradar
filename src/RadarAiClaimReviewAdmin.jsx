import React, { useCallback, useEffect, useMemo, useState } from "react";

const DECISIONS = [
  { value: "supported", label: "Evidência sustenta a afirmação" },
  { value: "contradicted", label: "Evidência contradiz a afirmação" },
  { value: "insufficient_evidence", label: "Evidência insuficiente" },
  { value: "needs_specialist_review", label: "Exige revisão especializada" },
];

const decisionLabel = value => DECISIONS.find(item => item.value === value)?.label || value;
const safeHttpsUrl = value => {
  try {
    const url = new URL(String(value ?? ""));
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
};

export default function RadarAiClaimReviewAdmin({ authClient, userId }) {
  const [candidates, setCandidates] = useState([]);
  const [events, setEvents] = useState([]);
  const [choices, setChoices] = useState({});
  const [rationales, setRationales] = useState({});
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadedForUser, setLoadedForUser] = useState("");

  const refresh = useCallback(async () => {
    if (!authClient || !userId) return;
    setLoading(true);
    setError("");
    try {
      const { data, error: invokeError } = await authClient.functions.invoke("radar-ai-claim-review", {
        body: { mode: "list_pending" },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      setCandidates(Array.isArray(data?.candidates) ? data.candidates : []);
      setEvents(Array.isArray(data?.reviewEvents) ? data.reviewEvents : []);
      setLoadedForUser(String(userId));
    } catch (err) {
      setCandidates([]);
      setEvents([]);
      setLoadedForUser(String(userId));
      setError(err?.message || "Não foi possível carregar a fila de revisão do Professor IA.");
    } finally {
      setLoading(false);
    }
  }, [authClient, userId]);

  useEffect(() => {
    setCandidates([]);
    setEvents([]);
    setChoices({});
    setRationales({});
    setLoadedForUser("");
    void refresh();
  }, [refresh]);

  const latestEvents = useMemo(() => {
    const map = new Map();
    for (const event of [...events].sort((a, b) => Number(a.decision_version) - Number(b.decision_version))) {
      map.set(String(event.candidate_id) + ":" + event.claim_index, event);
    }
    return map;
  }, [events]);

  const review = async (candidate, claimIndex) => {
    const key = String(candidate.id) + ":" + claimIndex;
    const decision = choices[key] || "";
    const rationale = String(rationales[key] || "").trim();
    if (!decision) {
      setError("Selecione uma decisão para esta afirmação.");
      return;
    }
    if (decision !== "supported" && rationale.length < 20) {
      setError("Para decisões diferentes de sustentada, registre ao menos 20 caracteres de justificativa.");
      return;
    }
    setBusy(key);
    setError("");
    setNotice("");
    try {
      const { data, error: invokeError } = await authClient.functions.invoke("radar-ai-claim-review", {
        body: {
          mode: "review_claim",
          candidateId: candidate.id,
          claimIndex,
          decision,
          rationale,
        },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      setNotice("Decisão registrada. Estado da resposta: " + String(data?.result?.status || "pendente") + ".");
      setChoices(current => ({ ...current, [key]: "" }));
      setRationales(current => ({ ...current, [key]: "" }));
      await refresh();
    } catch (err) {
      setError(err?.message || "Não foi possível registrar a decisão.");
    } finally {
      setBusy("");
    }
  };

  const visibleCandidates = loadedForUser === String(userId || "") && userId ? candidates : [];

  return (
    <section className="panel admin-panel radar-ai-claim-review" aria-label="Revisão humana das afirmações do Professor IA">
      <div className="admin-panel-heading">
        <div>
          <strong>Revisão de evidências do Professor IA</strong>
          <small>Analise cada afirmação contra a fonte original. Correspondência literal não equivale a sustentação semântica.</small>
        </div>
        <span className="discovery-status-pill">{visibleCandidates.length} pendente(s)</span>
      </div>
      <div className="question-ai-form-footer">
        <small>Somente administradores autorizados podem registrar decisões. O autor da resposta não pode revisar o próprio candidato.</small>
        <button type="button" className="detail-btn" onClick={() => void refresh()} disabled={loading || busy !== ""}>
          {loading ? "Atualizando…" : "Atualizar fila"}
        </button>
      </div>
      {error && <p className="auth-message error" role="alert">{error}</p>}
      {notice && <p className="auth-message success" role="status">{notice}</p>}
      {!loading && visibleCandidates.length === 0 && !error && <p className="muted">Nenhuma resposta aguardando revisão humana.</p>}
      {visibleCandidates.map(candidate => {
        const claims = Array.isArray(candidate.answer?.claims) ? candidate.answer.claims : [];
        const source = candidate.source_snapshot || {};
        const sourceUrl = safeHttpsUrl(source.url);
        return (
          <article className="question-ai-review-item" key={candidate.id}>
            <div className="question-ai-review-head">
              <strong>{source.title || "Resposta do Professor IA"} · Questão {candidate.question_id}</strong>
              <span>{new Date(candidate.created_at).toLocaleString("pt-BR")} · {claims.length} afirmação(ões)</span>
            </div>
            <p>{candidate.answer?.text || "Texto da resposta indisponível."}</p>
            <p>
              {sourceUrl
                ? <a href={sourceUrl} target="_blank" rel="noopener noreferrer">Abrir fonte original ↗</a>
                : <span>Fonte original sem URL HTTPS válida.</span>}
              {" · "}SHA-256 do snapshot: <code>{candidate.source_snapshot_sha256}</code>
            </p>
            <details>
              <summary>Consultar snapshot integral da fonte</summary>
              <pre className="question-ai-source-snapshot">{source.text || "Snapshot indisponível."}</pre>
              {source.officialContext && <><strong>Proveniência oficial verificada</strong><pre className="question-ai-source-snapshot">{source.officialContext}</pre></>}
            </details>
            {claims.map((claim, index) => {
              const key = String(candidate.id) + ":" + index;
              const previous = latestEvents.get(key);
              const evidence = Array.isArray(claim?.evidence) ? claim.evidence : [];
              return (
                <section className="question-ai-review-item" key={key} aria-label={"Afirmação " + (index + 1)}>
                  <div className="question-ai-review-head">
                    <strong>Afirmação {index + 1}</strong>
                    <span>{previous ? "Última decisão: " + decisionLabel(previous.decision) : "Aguardando decisão"}</span>
                  </div>
                  {previous && (
                    <div className="question-ai-review-history">
                      <small>
                        Revisão {previous.decision_version} · {previous.reviewed_at ? new Date(previous.reviewed_at).toLocaleString("pt-BR") : "data não informada"} · revisor autenticado
                      </small>
                      {previous.rationale && <p>Justificativa registrada: {previous.rationale}</p>}
                    </div>
                  )}
                  <p>{claim?.text || "Afirmação sem texto."}</p>
                  <strong>Evidências literais apresentadas</strong>
                  {evidence.length ? evidence.map((item, evidenceIndex) => (
                    <blockquote key={evidenceIndex}>{item.quote}</blockquote>
                  )) : <p className="auth-message error">Nenhuma evidência literal registrada.</p>}
                  <label>Decisão humana
                    <select
                      value={choices[key] || ""}
                      onChange={event => setChoices(current => ({ ...current, [key]: event.target.value }))}
                      disabled={busy === key}
                    >
                      <option value="">Selecione uma decisão</option>
                      {DECISIONS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </select>
                  </label>
                  <label>Justificativa (obrigatória, exceto quando sustentada)
                    <textarea
                      rows={2}
                      maxLength={2000}
                      value={rationales[key] || ""}
                      onChange={event => setRationales(current => ({ ...current, [key]: event.target.value }))}
                      disabled={busy === key}
                      placeholder="Explique por que a fonte sustenta, contradiz ou não permite concluir."
                    />
                  </label>
                  <div className="question-ai-review-actions">
                    <button type="button" className="primary-btn" disabled={busy !== ""} onClick={() => void review(candidate, index)}>
                      {busy === key ? "Registrando…" : previous ? "Registrar nova revisão" : "Registrar decisão"}
                    </button>
                  </div>
                </section>
              );
            })}
          </article>
        );
      })}
    </section>
  );
}

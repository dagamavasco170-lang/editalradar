/** Build one stable discipline/topic identity across learning modules. */
export function normalizeTopicIdentity({ discipline, topic } = {}) {
  const normalizedDiscipline = String(discipline ?? "").trim() || "Outras";
  const normalizedTopic = String(topic ?? "").trim() || normalizedDiscipline;

  return {
    discipline: normalizedDiscipline,
    topic: normalizedTopic,
    key: `${normalizedDiscipline}::${normalizedTopic}`,
  };
}

const APP_PAGES = new Set(["inicio", "concursos", "estudos", "favoritos", "comparar", "admin", "avisos"]);

const safeDecode = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
};

export function parseAppRoute(hash = "") {
  const value = typeof hash === "string" ? hash.trim() : "";
  const detailMatch = value.match(/^#concurso\/([^?]+)(?:\?(.*))?$/i);
  if (detailMatch) {
    const contestId = safeDecode(detailMatch[1]);
    const params = new URLSearchParams(detailMatch[2] || "");
    return {
      page: contestId ? "detalhes" : "concursos",
      contestId: contestId || null,
      detailOrigin: params.get("origem") === "favoritos" ? "favoritos" : "concursos"
    };
  }

  const page = value.replace(/^#/, "").split("?")[0].toLocaleLowerCase("pt-BR");
  return {
    page: APP_PAGES.has(page) ? page : "concursos",
    contestId: null,
    detailOrigin: "concursos"
  };
}

export function buildAppRoute({ page, contestId, detailOrigin } = {}) {
  if (page === "detalhes" && contestId != null && String(contestId).trim()) {
    const origin = detailOrigin === "favoritos" ? "favoritos" : "concursos";
    return `#concurso/${encodeURIComponent(String(contestId))}?origem=${origin}`;
  }
  return `#${APP_PAGES.has(page) ? page : "concursos"}`;
}

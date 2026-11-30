import { describe, expect, it } from "vitest";
import { buildAppRoute, parseAppRoute } from "./navigation.js";

describe("rotas da aplicação", () => {
  it("interpreta páginas principais e usa concursos como fallback seguro", () => {
    expect(parseAppRoute("#estudos")).toEqual({
      page: "estudos",
      contestId: null,
      detailOrigin: "concursos"
    });
    expect(parseAppRoute("#rota-inexistente").page).toBe("concursos");
    expect(parseAppRoute("").page).toBe("concursos");
  });

  it("gera e interpreta links compartilháveis para detalhes do concurso", () => {
    const hash = buildAppRoute({ page: "detalhes", contestId: "PC/AL 2026", detailOrigin: "favoritos" });
    expect(hash).toBe("#concurso/PC%2FAL%202026?origem=favoritos");
    expect(parseAppRoute(hash)).toEqual({
      page: "detalhes",
      contestId: "PC/AL 2026",
      detailOrigin: "favoritos"
    });
  });

  it("preserva a origem válida e não aceita valores arbitrários", () => {
    expect(parseAppRoute("#concurso/123?origem=admin").detailOrigin).toBe("concursos");
    expect(buildAppRoute({ page: "detalhes", contestId: 123, detailOrigin: "favoritos" }))
      .toBe("#concurso/123?origem=favoritos");
  });

  it("não gera rota de detalhes sem identificador", () => {
    expect(buildAppRoute({ page: "detalhes" })).toBe("#concursos");
  });

  it("trata identificadores com codificação inválida sem lançar exceção", () => {
    expect(parseAppRoute("#concurso/%E0%A4%A")).toEqual({
      page: "concursos",
      contestId: null,
      detailOrigin: "concursos"
    });
  });
});

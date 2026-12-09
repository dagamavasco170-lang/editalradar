import { describe, expect, it, vi } from "vitest";
import {
  buildNativeCatalogPage,
  normalizeNativeCatalogFilters,
  toNativeCatalogItem,
  toNativeContestDetail,
} from "./native-catalog-bridge.js";

const contests = [
  {
    id: 1,
    cargo: "Analista",
    orgao: "Tribunal A",
    nivel: "Superior",
    area: "Federal",
    estado: "Alagoas",
    localidade: "Maceió",
    status: "Inscrições abertas",
    vagas: 8,
    sourceUrl: "https://www.gov.br/orgaos/edital",
  },
  {
    id: 2,
    cargo: "Técnico",
    orgao: "Tribunal B",
    nivel: "Médio",
    area: "Estadual",
    estado: "Pernambuco",
    localidade: "Recife",
    status: "Autorizado · pré-edital",
    vagas: 20,
  },
  {
    id: 3,
    cargo: "Agente",
    orgao: "Prefeitura",
    nivel: "Médio",
    area: "Municipal",
    estado: "Alagoas",
    localidade: "Arapiraca",
    status: "Concurso listado · verificar",
    vagas: 100,
  },
];

describe("ponte de catálogo nativo", () => {
  it("normaliza filtros e limita texto recebido da interface nativa", () => {
    expect(
      normalizeNativeCatalogFilters({
        query: " x ".repeat(100),
        ocultarPreliminares: 1,
      }),
    ).toMatchObject({
      query: expect.any(String),
      nivel: "Todos os níveis",
      esfera: "Todas as esferas",
      ocultarPreliminares: false,
    });
    expect(
      normalizeNativeCatalogFilters({ query: " x ".repeat(100) }).query,
    ).toHaveLength(120);
  });

  it(
    "usa os mesmos filtros, pagina resultados e preserva opções do catálogo",
    () => {
      const page = buildNativeCatalogPage({
        catalog: contests,
        filters: {
          query: "tribunal",
          nivel: "Todos os níveis",
          esfera: "Todas as esferas",
          estado: "Todos os estados",
          localidade: "Todas as cidades",
          situacao: "Todas as situações",
        },
      });

      expect(page).toMatchObject({
        total: 2,
        page: 1,
        pageCount: 1,
        pageSize: 6,
        levels: expect.arrayContaining([
          "Todos os níveis",
          "Médio",
          "Superior",
        ]),
        states: expect.arrayContaining([
          "Todos os estados",
          "Alagoas",
          "Pernambuco",
        ]),
      });
      expect(page.items.map((item) => item.id)).toEqual(["1", "2"]);
    },
  );

  it(
    "filtra favoritos sem converter nem alterar identificadores originais",
    () => {
      const page = buildNativeCatalogPage({
        catalog: contests,
        favorites: [2],
        favoritesOnly: true,
      });

      expect(page.total).toBe(1);
      expect(page.items[0].id).toBe("2");
    },
  );

  it("ordena vagas e mantém registros sem quantitativo ao final", () => {
    const page = buildNativeCatalogPage({
      catalog: contests,
      sortMode: "vacancies",
      getVacancyAmount: (item) =>
        item.vagas == null ? null : Number(item.vagas),
    });

    expect(page.items.map((item) => item.id)).toEqual(["3", "2", "1"]);
  });

  it("aplica limite de página e impede índices inválidos", () => {
    const catalog = Array.from({ length: 15 }, (_, index) => ({
      id: index + 1,
      cargo: "Cargo " + index,
    }));
    const page = buildNativeCatalogPage({ catalog, page: 99 });

    expect(page.page).toBe(3);
    expect(page.items).toHaveLength(3);
    expect(buildNativeCatalogPage({ catalog, page: -4 }).page).toBe(1);
  });

  it("só encaminha URLs HTTPS reconhecidas como fonte oficial", () => {
    const valid = toNativeCatalogItem({
      id: 1,
      cargo: "Auditor",
      sourceUrl: "https://www.gov.br/orgaos/edital",
      url: "https://evil.example/ignore",
    });
    const rejected = toNativeCatalogItem({
      id: 2,
      cargo: "Técnico",
      sourceUrl: "javascript:alert(1)",
    });

    expect(valid.sourceUrl).toBe("https://www.gov.br/orgaos/edital");
    expect(rejected.sourceUrl).toBe("");
  });

  it(
    "preserva cronograma e período de inscrição validados nos detalhes",
    () => {
      const detail = toNativeContestDetail(
        {
          id: 9,
          cargo: "Analista",
          documentos: ["https://www.gov.br/edital.pdf"],
        },
        {
          timeline: [
            {
              date: new Date(2026, 11, 10, 12, 0, 0),
              label: "Prova ou avaliação",
              origin: "Observações da ficha",
              context: "A prova está prevista para 10/12/2026.",
            },
          ],
          registrationDeadline: {
            state: "open",
            startDate: "2026-12-01",
            endDate: "2026-12-20",
            sourceUrl: "https://www.gov.br/inscricoes",
          },
          salarySourceUrl: "https://www.gov.br/remuneracao",
        },
      );

      expect(detail.timeline).toEqual([
        {
          date: "2026-12-10",
          label: "Prova ou avaliação",
          origin: "Observações da ficha",
          context: "A prova está prevista para 10/12/2026.",
        },
      ]);
      expect(detail.documents).toEqual([
        {
          title: "Documento oficial",
          url: "https://www.gov.br/edital.pdf",
        },
      ]);
      expect(detail.registrationStatus).toBe("open");
      expect(detail.registrationSourceUrl).toBe(
        "https://www.gov.br/inscricoes",
      );
      expect(detail.salarySourceUrl).toBe(
        "https://www.gov.br/remuneracao",
      );
    },
  );

  it(
    "filtra documentos não oficiais e não expõe propriedades internas",
    () => {
      const detail = toNativeContestDetail({
        id: 7,
        cargo: "Analista",
        orgao: "Tribunal",
        status: "Edital publicado",
        sourceUrl: "https://www.gov.br/orgaos/edital",
        inscricaoUrl: "https://inscricao.tribunal.gov.br/edital",
        documentos: [
          "https://www.gov.br/orgaos/edital-text.pdf",
          {
            title: "Edital PDF",
            url: "https://www.gov.br/orgaos/edital.pdf",
          },
          {
            title: "Link suspeito",
            url: "https://evil.example/file.pdf",
          },
          "Texto legado sem endereço",
        ],
        internalSecret: "must never cross bridge",
      });

      expect(detail.documents).toEqual([
        {
          title: "Documento oficial",
          url: "https://www.gov.br/orgaos/edital-text.pdf",
        },
        {
          title: "Edital PDF",
          url: "https://www.gov.br/orgaos/edital.pdf",
        },
      ]);
      expect(detail.registrationUrl).toBe(
        "https://inscricao.tribunal.gov.br/edital",
      );
      expect(detail).not.toHaveProperty("internalSecret");
      expect(detail).not.toHaveProperty("inscricaoUrl");
    },
  );

  it("não falha com catálogos ou favoritos inválidos", () => {
    const sortByDeadline = vi.fn((items) => items.slice().reverse());
    const page = buildNativeCatalogPage({
      catalog: null,
      favorites: null,
      sortMode: "deadline",
      sortByDeadline,
    });

    expect(page.total).toBe(0);
    expect(page.items).toEqual([]);
    expect(sortByDeadline).toHaveBeenCalledOnce();
  });
});

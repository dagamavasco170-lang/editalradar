import {
  isPreliminaryContest,
  matchesContestCatalogFilters,
} from "./catalog-filters.js";
import { isTrustedOfficialUrl } from "./official-sources.js";

export const NATIVE_CATALOG_PAGE_SIZE = 6;

const DEFAULT_FILTERS = {
  query: "",
  nivel: "Todos os níveis",
  esfera: "Todas as esferas",
  estado: "Todos os estados",
  localidade: "Todas as cidades",
  situacao: "Todas as situações",
  ocultarPreliminares: false,
};

const boundedText = (value, limit = 180) =>
  String(value ?? "").trim().slice(0, limit);

const uniqueOptions = (items, field, fallback, limit = 100) => {
  const values = [...new Set(
    items.map((item) => boundedText(item?.[field], 100)).filter(Boolean),
  )]
    .sort((left, right) => left.localeCompare(right, "pt-BR"))
    .slice(0, limit);
  return [fallback, ...values];
};

const getOfficialUrl = (...values) => {
  for (const value of values) {
    const url = boundedText(value, 500);
    if (isTrustedOfficialUrl(url)) return url;
  }
  return "";
};

export const normalizeNativeCatalogFilters = (filters = {}) => ({
  query: boundedText(filters.query, 120),
  nivel: boundedText(filters.nivel, 80) || DEFAULT_FILTERS.nivel,
  esfera: boundedText(filters.esfera, 80) || DEFAULT_FILTERS.esfera,
  estado: boundedText(filters.estado, 100) || DEFAULT_FILTERS.estado,
  localidade:
    boundedText(filters.localidade, 100) || DEFAULT_FILTERS.localidade,
  situacao: boundedText(filters.situacao, 100) || DEFAULT_FILTERS.situacao,
  ocultarPreliminares: filters.ocultarPreliminares === true,
});

export const toNativeCatalogItem = (item, options = {}) => {
  if (!item || item.id == null) return null;
  return {
    id: boundedText(item.id, 64),
    sigla: boundedText(item.sigla, 24),
    cargo: boundedText(item.cargo, 120) || "Cargo não informado",
    orgao: boundedText(item.orgao, 100) || "Órgão não informado",
    status: boundedText(item.status, 100) || "Situação não informada",
    nivel: boundedText(item.nivel, 48) || "Não informado",
    esfera: boundedText(item.area, 40) || "Federal",
    estado: boundedText(item.estado, 48) || "Brasil",
    localidade: boundedText(item.localidade, 64) || "Brasil",
    vagas: boundedText(item.vagasTotais ?? item.vagas ?? "A divulgar", 32),
    remuneracao: boundedText(options.remuneracao, 80),
    preliminar: isPreliminaryContest(item),
    sourceUrl: getOfficialUrl(
      item.sourceUrl,
      item.url,
      options.defaultSourceUrl,
    ),
  };
};

export const toNativeContestDetail = (item, options = {}) => {
  if (!item || item.id == null) return null;
  const rawDocuments = Array.isArray(item.documentos)
    ? item.documentos
    : Array.isArray(item.documents)
      ? item.documents
      : [];
  const documents = rawDocuments
    .map((document) => {
      const rawUrl =
        typeof document === "string"
          ? document
          : document?.url ?? document?.href ?? document?.sourceUrl;
      const url = getOfficialUrl(rawUrl);
      if (!url) return null;
      return {
        title:
          boundedText(
            typeof document === "string"
              ? "Documento oficial"
              : document.title ?? document.titulo ?? document.label,
            100,
          ) || "Documento oficial",
        url,
      };
    })
    .filter(Boolean)
    .slice(0, 8);
  const timeline = (Array.isArray(options.timeline) ? options.timeline : [])
    .map((event) => {
      if (!event || typeof event !== "object") return null;
      const date =
        event.date instanceof Date && Number.isFinite(event.date.getTime())
          ? [
              event.date.getFullYear(),
              String(event.date.getMonth() + 1).padStart(2, "0"),
              String(event.date.getDate()).padStart(2, "0"),
            ].join("-")
          : boundedText(event.date, 24);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
      return {
        date,
        label: boundedText(event.label, 80) || "Data mencionada na ficha",
        origin: boundedText(event.origin, 80),
        context: boundedText(event.context, 220),
      };
    })
    .filter(Boolean)
    .slice(0, 24);
  const registrationDeadline =
    options.registrationDeadline &&
    typeof options.registrationDeadline === "object"
      ? options.registrationDeadline
      : null;

  return {
    id: boundedText(item.id, 64),
    sigla: boundedText(item.sigla, 24),
    cargo: boundedText(item.cargo, 160) || "Cargo não informado",
    orgao: boundedText(item.orgao, 120) || "Órgão não informado",
    vinculo: boundedText(item.vinculo, 140),
    status: boundedText(item.status, 120) || "Situação não informada",
    nivel: boundedText(item.nivel, 48) || "Não informado",
    esfera: boundedText(item.area, 40) || "Federal",
    estado: boundedText(item.estado, 48) || "Brasil",
    localidade: boundedText(item.localidade, 80) || "Brasil",
    vagas: boundedText(item.vagasTotais ?? item.vagas ?? "A divulgar", 40),
    remuneracao: boundedText(options.remuneracao, 100),
    banca: boundedText(item.banca, 100),
    atoOficial: boundedText(item.atoOficial, 180),
    observacao: boundedText(item.observacao, 1200),
    prazoInscricao: boundedText(item.prazoInscricao, 40),
    dataProva: boundedText(item.dataProva, 40),
    dataResultado: boundedText(item.dataResultado, 40),
    preliminar: isPreliminaryContest(item),
    sourceUrl: getOfficialUrl(
      item.sourceUrl,
      item.url,
      options.defaultSourceUrl,
    ),
    registrationUrl: getOfficialUrl(item.inscricaoUrl),
    salarySourceUrl: getOfficialUrl(
      options.salarySourceUrl,
      item.remuneracao?.sourceUrl,
      item.salario?.sourceUrl,
    ),
    registrationStatus: boundedText(registrationDeadline?.state, 24),
    registrationStartDate: boundedText(registrationDeadline?.startDate, 24),
    registrationEndDate: boundedText(registrationDeadline?.endDate, 24),
    registrationSourceUrl: getOfficialUrl(registrationDeadline?.sourceUrl),
    timeline,
    documents,
  };
};

export const buildNativeCatalogPage = ({
  catalog = [],
  favorites = [],
  filters = DEFAULT_FILTERS,
  favoritesOnly = false,
  page = 1,
  sortMode = "catalog",
  defaultSourceUrl = "",
  getSalaryAmount = () => null,
  getVacancyAmount = () => null,
  getStatusPriority = () => 5,
  sortByDeadline = null,
} = {}) => {
  const safeCatalog = Array.isArray(catalog)
    ? catalog.filter((item) => item && typeof item === "object")
    : [];
  const safeFavorites = Array.isArray(favorites) ? favorites : [];
  const normalizedFilters = normalizeNativeCatalogFilters(filters);
  let matching = safeCatalog.filter((item) =>
    matchesContestCatalogFilters(item, normalizedFilters),
  );

  if (favoritesOnly) {
    matching = matching.filter((item) => safeFavorites.includes(item.id));
  }

  let sorted = matching;
  if (sortMode === "deadline" && typeof sortByDeadline === "function") {
    sorted = sortByDeadline(matching);
  } else if (["salary", "vacancies", "status", "cargo"].includes(sortMode)) {
    sorted = [...matching].sort((left, right) => {
      if (sortMode === "salary" || sortMode === "vacancies") {
        const getValue =
          sortMode === "salary" ? getSalaryAmount : getVacancyAmount;
        const a = getValue(left);
        const b = getValue(right);
        if (a == null && b == null) return 0;
        if (a == null) return 1;
        if (b == null) return -1;
        return b - a;
      }
      if (sortMode === "status") {
        return (
          getStatusPriority(left) - getStatusPriority(right) ||
          String(left.cargo || "").localeCompare(
            String(right.cargo || ""),
            "pt-BR",
          )
        );
      }
      return String(left.cargo || "").localeCompare(
        String(right.cargo || ""),
        "pt-BR",
      );
    });
  }

  const total = sorted.length;
  const pageCount = Math.max(1, Math.ceil(total / NATIVE_CATALOG_PAGE_SIZE));
  const requestedPage = Number.isFinite(Number(page))
    ? Math.floor(Number(page))
    : 1;
  const currentPage = Math.min(Math.max(1, requestedPage), pageCount);
  const start = (currentPage - 1) * NATIVE_CATALOG_PAGE_SIZE;

  return {
    page: currentPage,
    pageCount,
    pageSize: NATIVE_CATALOG_PAGE_SIZE,
    total,
    favoritesOnly: favoritesOnly === true,
    items: sorted
      .slice(start, start + NATIVE_CATALOG_PAGE_SIZE)
      .map((item) =>
        toNativeCatalogItem(item, {
          remuneracao: optionsSafeSalary(item, getSalaryAmount),
          defaultSourceUrl,
        }),
      )
      .filter(Boolean),
    levels: uniqueOptions(safeCatalog, "nivel", DEFAULT_FILTERS.nivel, 20),
    states: uniqueOptions(safeCatalog, "estado", "Todos os estados", 40),
    cities: uniqueOptions(
      safeCatalog,
      "localidade",
      "Todas as cidades",
      120,
    ),
  };
};

const optionsSafeSalary = (item, getSalaryAmount) => {
  const amount = getSalaryAmount(item);
  if (amount == null || !Number.isFinite(Number(amount))) return "";
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 2,
  }).format(Number(amount));
};

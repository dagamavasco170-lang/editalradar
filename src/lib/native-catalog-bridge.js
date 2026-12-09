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
  const values = items
    .map((item) => boundedText(item?.[field], 100))
    .filter(Boolean);
  const unique = Array.from(new Set(values));
  unique.sort((left, right) => left.localeCompare(right, "pt-BR"));
  return [fallback, ...unique.slice(0, limit)];
};

const getOfficialUrl = (...values) => {
  for (const value of values) {
    const url = boundedText(value, 500);
    if (isTrustedOfficialUrl(url)) return url;
  }
  return "";
};

const getRawDocuments = (item) => {
  if (Array.isArray(item.documentos)) return item.documentos;
  if (Array.isArray(item.documents)) return item.documents;
  return [];
};

const getDocumentUrl = (document) => {
  if (typeof document === "string") return document;
  return document?.url ?? document?.href ?? document?.sourceUrl;
};

const getDocumentTitle = (document) => {
  if (typeof document === "string") return "Documento oficial";
  return document.title ?? document.titulo ?? document.label;
};

const formatTimelineDate = (value) => {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return year + "-" + month + "-" + day;
  }
  return boundedText(value, 24);
};

const normalizeTimeline = (events) => {
  if (!Array.isArray(events)) return [];
  return events
    .map((event) => {
      if (!event || typeof event !== "object") return null;
      const date = formatTimelineDate(event.date);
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

  const documents = getRawDocuments(item)
    .map((document) => {
      const url = getOfficialUrl(getDocumentUrl(document));
      if (!url) return null;
      return {
        title:
          boundedText(getDocumentTitle(document), 100) || "Documento oficial",
        url,
      };
    })
    .filter(Boolean)
    .slice(0, 8);

  const timeline = normalizeTimeline(options.timeline);
  const registrationDeadline = options.registrationDeadline;
  const deadline =
    registrationDeadline && typeof registrationDeadline === "object"
      ? registrationDeadline
      : null;
  const remuneration = item.remuneracao;
  const salary = item.salario;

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
      remuneration?.sourceUrl,
      salary?.sourceUrl,
    ),
    registrationStatus: boundedText(deadline?.state, 24),
    registrationStartDate: boundedText(deadline?.startDate, 24),
    registrationEndDate: boundedText(deadline?.endDate, 24),
    registrationSourceUrl: getOfficialUrl(deadline?.sourceUrl),
    timeline,
    documents,
  };
};

const sortCatalog = (items, options) => {
  const {
    sortMode,
    getSalaryAmount,
    getVacancyAmount,
    getStatusPriority,
    sortByDeadline,
  } = options;

  if (sortMode === "deadline" && typeof sortByDeadline === "function") {
    return sortByDeadline(items);
  }

  if (!["salary", "vacancies", "status", "cargo"].includes(sortMode)) {
    return items;
  }

  return [...items].sort((left, right) => {
    if (sortMode === "salary" || sortMode === "vacancies") {
      const getValue =
        sortMode === "salary" ? getSalaryAmount : getVacancyAmount;
      const leftValue = getValue(left);
      const rightValue = getValue(right);
      if (leftValue == null && rightValue == null) return 0;
      if (leftValue == null) return 1;
      if (rightValue == null) return -1;
      return rightValue - leftValue;
    }

    if (sortMode === "status") {
      const priorityDifference =
        getStatusPriority(left) - getStatusPriority(right);
      if (priorityDifference !== 0) return priorityDifference;
    }

    return String(left.cargo || "").localeCompare(
      String(right.cargo || ""),
      "pt-BR",
    );
  });
};

const formatSalary = (item, getSalaryAmount) => {
  const amount = getSalaryAmount(item);
  if (amount == null || !Number.isFinite(Number(amount))) return "";
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 2,
  }).format(Number(amount));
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

  const sorted = sortCatalog(matching, {
    sortMode,
    getSalaryAmount,
    getVacancyAmount,
    getStatusPriority,
    sortByDeadline,
  });
  const total = sorted.length;
  const pageCount = Math.max(1, Math.ceil(total / NATIVE_CATALOG_PAGE_SIZE));
  const numericPage = Number(page);
  const requestedPage = Number.isFinite(numericPage)
    ? Math.floor(numericPage)
    : 1;
  const currentPage = Math.min(Math.max(1, requestedPage), pageCount);
  const start = (currentPage - 1) * NATIVE_CATALOG_PAGE_SIZE;
  const pageItems = sorted.slice(start, start + NATIVE_CATALOG_PAGE_SIZE);
  const items = pageItems.map((item) =>
    toNativeCatalogItem(item, {
      remuneracao: formatSalary(item, getSalaryAmount),
      defaultSourceUrl,
    }),
  );

  return {
    page: currentPage,
    pageCount,
    pageSize: NATIVE_CATALOG_PAGE_SIZE,
    total,
    favoritesOnly: favoritesOnly === true,
    items: items.filter(Boolean),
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

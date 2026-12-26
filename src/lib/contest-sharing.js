import { buildAppRoute } from "./navigation.js";
import { isPreliminaryContest } from "./catalog-filters.js";
import { isTrustedOfficialUrl } from "./official-sources.js";

const cleanText = (value) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();

export function buildContestSharePayload(contest, location) {
  const contestId = String(contest?.id ?? "").trim();
  const origin = cleanText(location?.origin);
  const pathname =
    typeof location?.pathname === "string" && location.pathname.startsWith("/")
      ? location.pathname
      : "/";

  if (!contestId || !origin) return null;

  let shareUrl;
  try {
    const base = new URL(origin);
    const isLocalDevelopment =
      base.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(base.hostname);
    if (base.protocol !== "https:" && !isLocalDevelopment) return null;

    base.pathname = pathname;
    base.search = "";
    base.hash = buildAppRoute({
      page: "detalhes",
      contestId,
      detailOrigin: "concursos",
    });
    shareUrl = base.toString();
  } catch {
    return null;
  }

  const cargo = cleanText(contest?.cargo) || "Concurso público";
  const orgao = cleanText(contest?.orgao);
  const title = orgao ? `${cargo} — ${orgao}` : cargo;
  const officialLinks = [
    ...new Set(
      [contest?.sourceUrl, contest?.inscricaoUrl].filter(isTrustedOfficialUrl),
    ),
  ];
  const textLines = [
    `Situação: ${cleanText(contest?.status) || "Não informada"}`,
  ];

  if (isPreliminaryContest(contest)) {
    textLines.push(
      "Registro preliminar: confirme as informações na fonte oficial.",
    );
  }
  if (officialLinks.length) {
    textLines.push("", "Fonte(s) oficial(is):", ...officialLinks);
  }

  return { title, text: textLines.join("\n"), url: shareUrl };
}

export async function shareContestPayload(payload, { share, writeText } = {}) {
  if (
    !payload ||
    typeof payload.title !== "string" ||
    typeof payload.text !== "string" ||
    typeof payload.url !== "string"
  ) {
    return "unavailable";
  }

  if (typeof share === "function") {
    try {
      await share({
        title: payload.title,
        text: payload.text,
        url: payload.url,
      });
      return "shared";
    } catch (error) {
      if (error?.name === "AbortError") return "cancelled";
    }
  }

  if (typeof writeText !== "function") return "unavailable";

  const clipboardText = [payload.title, payload.text, payload.url]
    .filter(Boolean)
    .join("\n\n");
  try {
    await writeText(clipboardText);
    return "copied";
  } catch {
    return "unavailable";
  }
}

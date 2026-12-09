package br.com.editalradar.app

import org.json.JSONArray
import org.json.JSONObject

internal data class NativeCatalogFilters(
    val query: String = "",
    val nivel: String = "Todos os níveis",
    val esfera: String = "Todas as esferas",
    val estado: String = "Todos os estados",
    val localidade: String = "Todas as cidades",
    val situacao: String = "Todas as situações",
    val ocultarPreliminares: Boolean = false,
    val sortMode: String = "catalog",
)

internal data class NativeCatalogItem(
    val id: String,
    val sigla: String = "",
    val cargo: String,
    val orgao: String,
    val status: String,
    val nivel: String,
    val esfera: String,
    val estado: String,
    val localidade: String,
    val vagas: String,
    val remuneracao: String,
    val preliminar: Boolean,
    val sourceUrl: String?,
)

internal data class NativeCatalogPage(
    val page: Int = 1,
    val pageCount: Int = 1,
    val pageSize: Int = 6,
    val total: Int = 0,
    val favoritesOnly: Boolean = false,
    val items: List<NativeCatalogItem> = emptyList(),
    val levels: List<String> = listOf("Todos os níveis"),
    val states: List<String> = listOf("Todos os estados"),
    val cities: List<String> = listOf("Todas as cidades"),
    val isLoading: Boolean = false,
    val error: String = "",
)

internal data class NativeCatalogDocument(
    val title: String,
    val url: String,
)

internal data class NativeContestTimelineEvent(
    val date: String,
    val label: String,
    val origin: String,
    val context: String,
)

internal data class NativeContestDetail(
    val id: String,
    val sigla: String,
    val cargo: String,
    val orgao: String,
    val vinculo: String,
    val status: String,
    val nivel: String,
    val esfera: String,
    val estado: String,
    val localidade: String,
    val vagas: String,
    val remuneracao: String,
    val banca: String,
    val atoOficial: String,
    val observacao: String,
    val prazoInscricao: String,
    val dataProva: String,
    val dataResultado: String,
    val preliminar: Boolean,
    val registrationStatus: String,
    val registrationStartDate: String,
    val registrationEndDate: String,
    val registrationSourceUrl: String?,
    val timeline: List<NativeContestTimelineEvent>,
    val sourceUrl: String?,
    val registrationUrl: String?,
    val salarySourceUrl: String?,
    val documents: List<NativeCatalogDocument>,
)

internal object NativeCatalogPayloadParser {
    private fun JSONObject.text(
        key: String,
        limit: Int,
    ): String {
        val raw = opt(key)
        if (raw == null || raw == JSONObject.NULL) return ""
        return when (raw) {
            is String -> raw
            is Number, is Boolean -> raw.toString()
            else -> ""
        }.trim().take(limit)
    }

    private fun JSONArray.options(
        fallback: String,
        limit: Int,
    ): List<String> {
        val values =
            buildList {
                add(fallback)
                for (index in 0 until length()) {
                    val value = optString(index, "").trim().take(100)
                    if (value.isNotBlank()) add(value)
                }
            }
        return values.distinct().take(limit)
    }

    fun parsePage(payload: JSONObject): NativeCatalogPage {
        val rawItems = payload.optJSONArray("items") ?: JSONArray()
        val items =
            buildList {
                for (index in 0 until minOf(rawItems.length(), 6)) {
                    val item = rawItems.optJSONObject(index) ?: continue
                    val id = item.text("id", 64)
                    if (id.isBlank()) continue
                    add(
                        NativeCatalogItem(
                            id = id,
                            sigla = item.text("sigla", 24),
                            cargo = item.text("cargo", 120).ifBlank { "Cargo não informado" },
                            orgao = item.text("orgao", 100).ifBlank { "Órgão não informado" },
                            status = item.text("status", 100).ifBlank { "Situação não informada" },
                            nivel = item.text("nivel", 48).ifBlank { "Não informado" },
                            esfera = item.text("esfera", 40).ifBlank { "Federal" },
                            estado = item.text("estado", 48).ifBlank { "Brasil" },
                            localidade = item.text("localidade", 64).ifBlank { "Brasil" },
                            vagas = item.text("vagas", 32).ifBlank { "A divulgar" },
                            remuneracao = item.text("remuneracao", 80),
                            preliminar = item.optBoolean("preliminar", false),
                            sourceUrl = NativeOfficialSourcePolicy.trustedHttpsUrl(item.text("sourceUrl", 500)),
                        ),
                    )
                }
            }

        val pageCount = payload.optInt("pageCount", 1).coerceIn(1, 100_000)
        return NativeCatalogPage(
            page = payload.optInt("page", 1).coerceIn(1, pageCount),
            pageCount = pageCount,
            pageSize = payload.optInt("pageSize", 6).coerceIn(1, 6),
            total = payload.optInt("total", 0).coerceIn(0, 1_000_000),
            favoritesOnly = payload.optBoolean("favoritesOnly", false),
            items = items,
            levels =
                payload.optJSONArray("levels")?.options("Todos os níveis", 21)
                    ?: listOf("Todos os níveis"),
            states =
                payload.optJSONArray("states")?.options("Todos os estados", 41)
                    ?: listOf("Todos os estados"),
            cities =
                payload.optJSONArray("cities")?.options("Todas as cidades", 121)
                    ?: listOf("Todas as cidades"),
        )
    }

    fun parseDetail(payload: JSONObject): NativeContestDetail? {
        val id = payload.text("id", 64)
        if (id.isBlank()) return null
        val rawDocuments = payload.optJSONArray("documents") ?: JSONArray()
        val documents =
            buildList {
                for (index in 0 until minOf(rawDocuments.length(), 8)) {
                    val document = rawDocuments.optJSONObject(index) ?: continue
                    val url = NativeOfficialSourcePolicy.trustedHttpsUrl(document.text("url", 500)) ?: continue
                    val title = document.text("title", 100).ifBlank { "Documento oficial" }
                    add(NativeCatalogDocument(title, url))
                }
            }
        val rawTimeline = payload.optJSONArray("timeline") ?: JSONArray()
        val timeline =
            buildList {
                for (index in 0 until minOf(rawTimeline.length(), 24)) {
                    val event = rawTimeline.optJSONObject(index) ?: continue
                    val date = event.text("date", 10)
                    if (!Regex("\\\\d{4}-\\\\d{2}-\\\\d{2}").matches(date)) continue
                    add(
                        NativeContestTimelineEvent(
                            date = date,
                            label = event.text("label", 80).ifBlank { "Data mencionada na ficha" },
                            origin = event.text("origin", 80),
                            context = event.text("context", 220),
                        ),
                    )
                }
            }

        return NativeContestDetail(
            id = id,
            sigla = payload.text("sigla", 24),
            cargo = payload.text("cargo", 160).ifBlank { "Cargo não informado" },
            orgao = payload.text("orgao", 120).ifBlank { "Órgão não informado" },
            vinculo = payload.text("vinculo", 140),
            status = payload.text("status", 120).ifBlank { "Situação não informada" },
            nivel = payload.text("nivel", 48).ifBlank { "Não informado" },
            esfera = payload.text("esfera", 40).ifBlank { "Federal" },
            estado = payload.text("estado", 48).ifBlank { "Brasil" },
            localidade = payload.text("localidade", 80).ifBlank { "Brasil" },
            vagas = payload.text("vagas", 40).ifBlank { "A divulgar" },
            remuneracao = payload.text("remuneracao", 100),
            banca = payload.text("banca", 100),
            atoOficial = payload.text("atoOficial", 180),
            observacao = payload.text("observacao", 1_200),
            prazoInscricao = payload.text("prazoInscricao", 40),
            dataProva = payload.text("dataProva", 40),
            dataResultado = payload.text("dataResultado", 40),
            preliminar = payload.optBoolean("preliminar", false),
            registrationStatus = payload.text("registrationStatus", 24),
            registrationStartDate = payload.text("registrationStartDate", 24),
            registrationEndDate = payload.text("registrationEndDate", 24),
            registrationSourceUrl = NativeOfficialSourcePolicy.trustedHttpsUrl(payload.text("registrationSourceUrl", 500)),
            timeline = timeline,
            sourceUrl = NativeOfficialSourcePolicy.trustedHttpsUrl(payload.text("sourceUrl", 500)),
            registrationUrl = NativeOfficialSourcePolicy.trustedHttpsUrl(payload.text("registrationUrl", 500)),
            salarySourceUrl = NativeOfficialSourcePolicy.trustedHttpsUrl(payload.text("salarySourceUrl", 500)),
            documents = documents,
        )
    }
}

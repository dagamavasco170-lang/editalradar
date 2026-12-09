package br.com.editalradar.app

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NativeCatalogPayloadParserTest {
    @Test
    fun parsesOnlyBoundedCatalogRecordsAndTrustedSourceLinks() {
        val payload =
            JSONObject()
                .put("page", 2)
                .put("pageCount", 4)
                .put("total", 19)
                .put(
                    "items",
                    JSONArray()
                        .put(
                            JSONObject()
                                .put("id", 42)
                                .put("cargo", "Auditor")
                                .put("orgao", "Banco Central")
                                .put("sourceUrl", "https://www.gov.br/concursos"),
                        ).put(JSONObject().put("id", "").put("cargo", "Ignorar"))
                        .put(
                            JSONObject()
                                .put("id", "43")
                                .put("cargo", "Técnico")
                                .put("sourceUrl", "https://attacker.example/edital"),
                        ),
                )

        val result = NativeCatalogPayloadParser.parsePage(payload)

        assertEquals(2, result.page)
        assertEquals(4, result.pageCount)
        assertEquals(19, result.total)
        assertEquals(2, result.items.size)
        assertEquals("42", result.items[0].id)
        assertEquals("https://www.gov.br/concursos", result.items[0].sourceUrl)
        assertNull(result.items[1].sourceUrl)
    }

    @Test
    fun clampsPaginationAndTextAndParsesFilterOptions() {
        val oversized = "x".repeat(1_000)
        val payload =
            JSONObject()
                .put("page", 900)
                .put("pageCount", 3)
                .put("pageSize", 100)
                .put("total", 1_000_001)
                .put("items", JSONArray().put(JSONObject().put("id", 1).put("cargo", oversized)))
                .put("levels", JSONArray().put("Superior").put("Médio"))
                .put("states", JSONArray().put("Alagoas"))
                .put("cities", JSONArray().put("Maceió"))

        val result = NativeCatalogPayloadParser.parsePage(payload)

        assertEquals(3, result.page)
        assertEquals(3, result.pageCount)
        assertEquals(6, result.pageSize)
        assertEquals(1_000_000, result.total)
        assertEquals(
            120,
            result.items
                .first()
                .cargo.length,
        )
        assertTrue(result.levels.contains("Todos os níveis"))
        assertTrue(result.states.contains("Alagoas"))
        assertTrue(result.cities.contains("Maceió"))
    }

    @Test
    fun rejectsUnsafeUrlsAndLimitsDetailDocuments() {
        val payload =
            JSONObject()
                .put("id", "contest-1")
                .put("cargo", "Auditor")
                .put("sourceUrl", "https://evil.example/notice")
                .put("registrationUrl", "https://www.gov.br/inscricoes")
                .put("registrationStatus", "open")
                .put("registrationStartDate", "2026-12-01")
                .put("registrationEndDate", "2026-12-20")
                .put("registrationSourceUrl", "https://www.gov.br/concursos")
                .put(
                    "timeline",
                    JSONArray().put(
                        JSONObject()
                            .put("date", "2026-12-10")
                            .put("label", "Prova ou avaliação")
                            .put("origin", "Observações da ficha")
                            .put("context", "Data citada no texto oficial."),
                    ),
                ).put(
                    "documents",
                    JSONArray()
                        .put(JSONObject().put("title", "Edital").put("url", "https://www.gov.br/edital.pdf"))
                        .put(JSONObject().put("title", "Ata falsa").put("url", "https://evil.example/ata.pdf")),
                )

        val result = NativeCatalogPayloadParser.parseDetail(payload)

        assertEquals("contest-1", result?.id)
        assertNull(result?.sourceUrl)
        assertEquals("https://www.gov.br/inscricoes", result?.registrationUrl)
        assertEquals("open", result?.registrationStatus)
        assertEquals("2026-12-01", result?.registrationStartDate)
        assertEquals("2026-12-20", result?.registrationEndDate)
        assertEquals("https://www.gov.br/concursos", result?.registrationSourceUrl)
        assertEquals(1, result?.timeline?.size)
        assertEquals("2026-12-10", result?.timeline?.first()?.date)
        assertEquals(1, result?.documents?.size)
        assertEquals("Edital", result?.documents?.first()?.title)
    }

    @Test
    fun requiresAStableIdForContestDetails() {
        assertNull(NativeCatalogPayloadParser.parseDetail(JSONObject().put("cargo", "Sem identificação")))
        assertFalse(NativeCatalogPayloadParser.parsePage(JSONObject()).items.isNotEmpty())
    }
}

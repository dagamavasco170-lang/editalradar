package br.com.editalradar.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class NativeContestCatalogScreenTest {
    @get:Rule
    val composeRule = createComposeRule()

    @Test
    fun displaysNativeCatalogAndOpensSelectedContest() {
        var openedId = ""
        var requestedPage = 0
        val page =
            NativeCatalogPage(
                total = 1,
                items =
                    listOf(
                        NativeCatalogItem(
                            id = "42",
                            sigla = "BCB",
                            cargo = "Auditor Fiscal",
                            orgao = "Banco Central",
                            status = "Inscrições abertas",
                            nivel = "Superior",
                            esfera = "Federal",
                            estado = "Alagoas",
                            localidade = "Maceió",
                            vagas = "10",
                            remuneracao = "R$ 20.000",
                            preliminar = false,
                            sourceUrl = "https://www.gov.br/concursos",
                        ),
                    ),
            )

        composeRule.setContent {
            NativeContestCatalogScreen(
                page = page,
                detail = null,
                detailLoading = false,
                favoritesOnly = false,
                darkTheme = false,
                refreshKey = 0,
                onRequestPage = { _, pageNumber, _ -> requestedPage = pageNumber },
                onOpenContest = { openedId = it },
                onBackFromDetail = {},
                onOpenOfficialSource = {},
            )
        }

        composeRule.onNodeWithText("Concursos").assertIsDisplayed()
        composeRule.onNodeWithText("Auditor Fiscal").assertIsDisplayed()
        composeRule.onNodeWithText("Banco Central").assertIsDisplayed()
        composeRule.onNodeWithContentDescription("Abrir concurso: Auditor Fiscal").performClick()

        assertEquals("42", openedId)
        composeRule.waitUntil(timeoutMillis = 2_000) { requestedPage == 1 }
    }

    @Test
    fun rendersNativeContestDetailWithOnlyVerifiedSources() {
        val detail =
            NativeContestDetail(
                id = "42",
                sigla = "BCB",
                cargo = "Auditor Fiscal",
                orgao = "Banco Central",
                vinculo = "Concurso público 2026",
                status = "Edital publicado",
                nivel = "Superior",
                esfera = "Federal",
                estado = "Alagoas",
                localidade = "Maceió",
                vagas = "10",
                remuneracao = "R$ 20.000",
                banca = "FGV",
                atoOficial = "Portaria MGI nº 5.508",
                observacao = "Confira as orientações do órgão.",
                prazoInscricao = "20/12/2026",
                dataProva = "10/01/2027",
                dataResultado = "",
                preliminar = false,
                registrationStatus = "open",
                registrationStartDate = "2026-12-01",
                registrationEndDate = "2026-12-20",
                registrationSourceUrl = "https://www.gov.br/concursos",
                timeline =
                    listOf(
                        NativeContestTimelineEvent(
                            date = "2026-12-10",
                            label = "Prova ou avaliação",
                            origin = "Observações da ficha",
                            context = "Data citada no texto oficial.",
                        ),
                    ),
                sourceUrl = "https://www.gov.br/concursos",
                registrationUrl = null,
                salarySourceUrl = null,
                documents = emptyList(),
            )

        composeRule.setContent {
            NativeContestCatalogScreen(
                page = NativeCatalogPage(),
                detail = detail,
                detailLoading = false,
                favoritesOnly = false,
                darkTheme = false,
                refreshKey = 0,
                onRequestPage = { _, _, _ -> },
                onOpenContest = {},
                onBackFromDetail = {},
                onOpenOfficialSource = {},
            )
        }

        composeRule.onNodeWithText("Auditor Fiscal").assertIsDisplayed()
        composeRule.onNodeWithText("Banco Central · Concurso público 2026").assertIsDisplayed()
        composeRule.onNodeWithText("Portaria MGI nº 5.508").assertIsDisplayed()
        composeRule.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("Abrir fonte oficial"))
        composeRule.onNodeWithText("Abrir fonte oficial").assertIsDisplayed()
        composeRule.onNodeWithText("10/01/2027").assertIsDisplayed()
    }
}

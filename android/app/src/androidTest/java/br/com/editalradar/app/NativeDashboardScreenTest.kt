package br.com.editalradar.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class NativeDashboardScreenTest {
    @get:Rule
    val composeRule = createComposeRule()

    @Test
    fun rendersCatalogFavoritesRoutineAndUpcomingMilestones() {
        var openedContests = false
        var openedFavorites = false
        var openedStudy = false
        val summary =
            NativeDashboardSummary(
                catalogCount = 24,
                favoriteCount = 3,
                completedTasks = 2,
                totalTasks = 4,
                milestones =
                    listOf(
                        NativeDashboardMilestone(
                            id = "44|deadline|2026-12-20",
                            label = "Fim das inscrições",
                            title = "Analista",
                            organization = "Tribunal",
                            date = "20/12/2026",
                        ),
                    ),
            )

        composeRule.setContent {
            NativeDashboardScreen(
                summary = summary,
                onOpenContests = { openedContests = true },
                onOpenStudy = { openedStudy = true },
                onOpenFavorites = { openedFavorites = true },
            )
        }

        composeRule.onNodeWithText("24").assertIsDisplayed()
        composeRule.onNodeWithText("3").assertIsDisplayed()
        composeRule.onNodeWithText("2 de 4 tarefas concluídas").assertIsDisplayed()
        composeRule.onNodeWithText("Fim das inscrições").assertIsDisplayed()
        composeRule.onNodeWithText("20/12/2026").assertIsDisplayed()

        composeRule.onNodeWithContentDescription("Concursos: 24. Consultar concursos").performClick()
        composeRule.onNodeWithContentDescription("Favoritos: 3. Consultar favoritos").performClick()
        composeRule.onNodeWithText("Abrir Área de Estudos").performClick()

        assertEquals(true, openedContests)
        assertEquals(true, openedFavorites)
        assertEquals(true, openedStudy)
    }

    @Test
    fun emptyMilestoneStateIsExplicitAndProgressIsBounded() {
        assertEquals(0, NativeDashboardSummary(totalTasks = 0).taskProgressPercent)
        assertEquals(100, NativeDashboardSummary(completedTasks = 9, totalTasks = 4).taskProgressPercent)

        composeRule.setContent {
            NativeDashboardScreen(
                summary = NativeDashboardSummary(catalogCount = 0, totalTasks = 0),
                onOpenContests = {},
                onOpenStudy = {},
                onOpenFavorites = {},
            )
        }

        composeRule.onNodeWithText("Nenhum prazo ou etapa futura identificado no catálogo atualizado.").assertIsDisplayed()
        composeRule.onNodeWithText("Organize suas próximas sessões na Área de Estudos.").assertIsDisplayed()
    }
}

package br.com.editalradar.app.study

import androidx.compose.ui.test.assertDoesNotExist
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class NativeStudyVideoLessonsScreenTest {
    @get:Rule
    val composeRule = createComposeRule()

    @Test
    fun displaysLessonsAndFiltersBySubject() {
        composeRule.setContent {
            NativeStudyVideoLessonsScreen(
                userId = "video-lessons-test-user",
                onBack = {},
            )
        }

        composeRule.onNodeWithText("Videoaulas").assertIsDisplayed()
        composeRule.onNodeWithText("Classes de palavras para concursos").assertIsDisplayed()
        composeRule.onNodeWithText("Controle de constitucionalidade").assertIsDisplayed()

        composeRule.onNodeWithText("Direito Constitucional").performClick()

        composeRule.onNodeWithText("Classes de palavras para concursos").assertDoesNotExist()
        composeRule.onNodeWithText("Controle de constitucionalidade").assertIsDisplayed()
    }

    @Test
    fun backActionReturnsToTheWebStudyArea() {
        var backPressed = false

        composeRule.setContent {
            NativeStudyVideoLessonsScreen(
                userId = "video-lessons-back-test-user",
                onBack = { backPressed = true },
            )
        }

        composeRule.onNodeWithText("Voltar").performClick()
        composeRule.runOnIdle {
            assertTrue(backPressed)
        }
    }
}

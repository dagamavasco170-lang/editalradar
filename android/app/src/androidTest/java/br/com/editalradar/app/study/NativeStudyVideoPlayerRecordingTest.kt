package br.com.editalradar.app.study

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class NativeStudyVideoPlayerRecordingTest {
    @get:Rule
    val composeRule = createComposeRule()

    @Test
    fun capturesSelectedVideoLessonPlayerForDiagnostics() {
        composeRule.setContent {
            NativeStudyVideoLessonsScreen(
                userId = "video-lessons-recording-test-user",
                onBack = {},
            )
        }

        composeRule.onNodeWithText("Classes de palavras para concursos").performClick()
        composeRule.waitUntil(timeoutMillis = 30_000) {
            composeRule.onAllNodesWithText("Abrir esta aula no YouTube")
                .fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithText("Abrir esta aula no YouTube").assertIsDisplayed()
        composeRule.waitForIdle()
        Thread.sleep(45_000)
    }
}

package br.com.editalradar.app.study

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import br.com.editalradar.app.MainActivity
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class NativeStudyVideoPlayerRecordingTest {
    @get:Rule
    val composeRule = createAndroidComposeRule<MainActivity>()

    @Test
    fun capturesSelectedVideoLessonPlayerForDiagnostics() {
        composeRule.setContent {
            NativeStudyVideoLessonsScreen(
                userId = "video-lessons-recording-test-user",
                onBack = {},
            )
        }

        // Use the real app Activity so the recording process can verify that the
        // EditalRadar stays foreground while the selected lesson is displayed.
        composeRule.onNodeWithText("Classes de palavras para concursos").performClick()

        // This action exists only after selectedLessonId changes and the player
        // section is composed. A passing test must prove that the lesson actually
        // opened, not merely that the catalog screen rendered.
        composeRule.onNodeWithText("Marcar aula como concluída").assertIsDisplayed()

        // WebView rendering runs outside Compose's idling clock. The recording
        // script waits for the WebViewClient onPageFinished log before tapping.
        Thread.sleep(45_000)
    }
}

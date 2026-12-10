package br.com.editalradar.app.study

import androidx.compose.ui.platform.ComposeView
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
        // MainActivity installs its own native/Compose content during onCreate.
        // Replace the content root explicitly instead of calling the test rule's
        // setContent(), which fails when the Activity has already set content.
        composeRule.activity.runOnUiThread {
            composeRule.activity.setContentView(
                ComposeView(composeRule.activity).apply {
                    setContent {
                        NativeStudyVideoLessonsScreen(
                            userId = "video-lessons-recording-test-user",
                            onBack = {},
                        )
                    }
                },
            )
        }
        composeRule.waitForIdle()

        composeRule.onNodeWithText("Classes de palavras para concursos").performClick()
        composeRule.onNodeWithText("Marcar aula como concluída").assertIsDisplayed()

        // WebView rendering runs outside Compose's idling clock. The recording
        // script waits for the WebViewClient onPageFinished log before tapping.
        Thread.sleep(70_000)
    }
}

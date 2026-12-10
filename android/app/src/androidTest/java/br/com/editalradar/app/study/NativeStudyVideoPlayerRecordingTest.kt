package br.com.editalradar.app.study

import androidx.compose.ui.test.junit4.createComposeRule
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

        // Confirma apenas a navegação Compose até a aula. A WebView do YouTube
        // possui uma árvore de acessibilidade própria e variável no emulador;
        // a presença do fallback é validada pela captura visual separada.
        composeRule.onNodeWithText("Classes de palavras para concursos").performClick()
        // A WebView de vídeo mantém trabalho de renderização fora do clock do
        // Compose; waitForIdle() pode nunca estabilizar e encerra a instrumentação
        // antes de o player carregar. O script externo aguarda onPageFinished.
        Thread.sleep(45_000)
    }
}

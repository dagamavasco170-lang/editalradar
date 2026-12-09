package br.com.editalradar.app.study

import android.view.View
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import androidx.webkit.WebViewMediaIntegrityApiStatusConfig
import org.junit.Assert.assertFalse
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
        composeRule.onNodeWithText("Direito Constitucional").performClick()

        composeRule.onAllNodesWithText("Classes de palavras para concursos").assertCountEquals(0)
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

    @Test
    fun loadsLessonsFromAuthenticatedRepository() {
        val repository =
            object : StudyVideoLessonsRepository {
                override suspend fun getLessons() =
                    listOf(
                        NativeVideoLesson(
                            id = "remote-lesson",
                            title = "Aula remota sincronizada",
                            subject = "Direito Penal",
                            topic = "Crimes contra a administração",
                            channel = "Canal de concursos",
                            videoId = "abcdefghijk",
                        ),
                    )

                override suspend fun getProgress() =
                    listOf(
                        NativeVideoLessonProgress(videoId = "abcdefghijk", watched = true),
                    )

                override suspend fun saveProgress(
                    videoId: String,
                    watched: Boolean?,
                    opened: Boolean,
                    lastPositionSeconds: Int?,
                ) = Unit

                override suspend fun searchLessons(
                    query: String,
                    subject: String?,
                    board: String?,
                ) = emptyList<NativeVideoLesson>()
            }

        composeRule.setContent {
            NativeStudyVideoLessonsScreen(
                userId = "remote-video-lessons-test",
                repository = repository,
                onBack = {},
            )
        }

        composeRule.waitUntil(5_000) {
            composeRule
                .onAllNodesWithText("Aula remota sincronizada")
                .fetchSemanticsNodes()
                .isNotEmpty()
        }
        composeRule.onNodeWithText("1 de 1 aulas concluídas").assertIsDisplayed()
    }

    @Test
    fun detectsYouTubeBotVerificationInsteadOfTreatingEmbedLoadAsPlayback() {
        assertTrue(isYouTubeBotVerificationRequired("true"))
        assertFalse(isYouTubeBotVerificationRequired("false"))
        assertFalse(isYouTubeBotVerificationRequired(null))
    }

    @Test
    fun alwaysShowsDirectYouTubeFallbackForSelectedLesson() {
        composeRule.setContent {
            NativeStudyVideoLessonsScreen(
                userId = "video-lessons-fallback-test-user",
                onBack = {},
            )
        }

        composeRule.onNodeWithText("Classes de palavras para concursos").performClick()
        composeRule
            .onNodeWithText(
                "Se o YouTube solicitar login ou uma verificação, ou o player não carregar, abra esta aula diretamente no YouTube.",
            ).assertIsDisplayed()
        composeRule.onNodeWithText("Abrir esta aula no YouTube").assertIsDisplayed()
    }

    @Test
    fun configuresWebViewForEmbeddedYouTubePlaybackWithoutEnablingFileAccess() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext

        // Android WebView must be constructed, inspected, and destroyed on a thread
        // with a prepared Looper. Instrumentation's main-thread dispatcher provides it.
        instrumentation.runOnMainSync {
            val webView = WebView(context)
            try {
                configureYouTubeWebViewSettings(webView)
                webView.setLayerType(View.LAYER_TYPE_HARDWARE, null)

                assertTrue(webView.layerType == View.LAYER_TYPE_HARDWARE)
                assertTrue(webView.settings.javaScriptEnabled)
                assertTrue(webView.settings.domStorageEnabled)
                assertFalse(webView.settings.mediaPlaybackRequiresUserGesture)
                assertFalse(webView.settings.allowFileAccess)
                assertFalse(webView.settings.allowContentAccess)
                assertTrue(CookieManager.getInstance().acceptThirdPartyCookies(webView))
            } finally {
                webView.destroy()
            }
        }
    }

    @Test
    fun enablesWebViewMediaIntegrityWithApplicationIdentityWhenSupported() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext

        instrumentation.runOnMainSync {
            val webView = WebView(context)
            try {
                val supported =
                    WebViewFeature.isFeatureSupported(
                        WebViewFeature.WEBVIEW_MEDIA_INTEGRITY_API_STATUS,
                    )
                val configured = configureYouTubeMediaIntegrity(webView)

                assertTrue(configured == supported)
                if (supported) {
                    val effectiveConfig =
                        WebSettingsCompat.getWebViewMediaIntegrityApiStatus(webView.settings)
                    assertTrue(
                        effectiveConfig.defaultStatus ==
                            WebViewMediaIntegrityApiStatusConfig.WEBVIEW_MEDIA_INTEGRITY_API_ENABLED,
                    )
                }
            } finally {
                webView.destroy()
            }
        }
    }

    @Test
    fun buildsDirectYouTubeEmbedRequestWithApplicationReferer() {
        val embedUrl = youtubeEmbedUrl("jotiPMGFOqo")

        assertTrue(
            embedUrl ==
                "https://www.youtube.com/embed/jotiPMGFOqo?playsinline=1&rel=0",
        )
        assertTrue(youtubeEmbedHeaders()["Referer"] == "https://br.com.editalradar.app/")
        assertTrue(YOUTUBE_ANDROID_APP_REFERRER == "https://br.com.editalradar.app/")
        assertFalse(embedUrl.orEmpty().contains("youtube-nocookie.com"))
        assertFalse(embedUrl.orEmpty().contains("origin="))
        assertFalse(embedUrl.orEmpty().contains("enablejsapi="))
        assertTrue(youtubeEmbedUrl("invalid") == null)
    }
}

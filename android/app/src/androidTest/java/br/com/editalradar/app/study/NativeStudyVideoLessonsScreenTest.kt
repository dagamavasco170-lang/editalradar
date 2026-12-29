package br.com.editalradar.app.study

import android.content.Context
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import androidx.webkit.WebViewMediaIntegrityApiStatusConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

private const val FOCUS_CONCURSOS_VIDEO_TITLE =
    "Direito Administrativo para Concursos | Princípios da Administração Pública - Teoria Completa"

private const val GRAN_LOGICAL_DIAGRAMS_VIDEO_TITLE =
    "Concurso Polícia Federal: Gabaritando Raciocínio Lógico | " +
        "Diagramas Lógicos"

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
    fun findsPublishedFocusLessonInLocalCatalogSearch() {
        composeRule.setContent {
            NativeStudyVideoLessonsScreen(
                userId = null,
                onBack = {},
            )
        }

        composeRule.onNodeWithText("Buscar assunto ou aula").performTextInput("Focus Concursos")
        composeRule.onNodeWithText(FOCUS_CONCURSOS_VIDEO_TITLE).assertIsDisplayed()
    }

    @Test
    fun findsGranLogicalDiagramsLessonInLocalCatalogSearch() {
        composeRule.setContent {
            NativeStudyVideoLessonsScreen(
                userId = null,
                onBack = {},
            )
        }

        composeRule
            .onNodeWithText("Buscar assunto ou aula")
            .performTextInput("Diagramas lógicos")
        composeRule
            .onNodeWithText(GRAN_LOGICAL_DIAGRAMS_VIDEO_TITLE)
            .assertIsDisplayed()
    }

    @Test
    fun showsEmptySearchStateAndAllowsClearingFilters() {
        composeRule.setContent {
            NativeStudyVideoLessonsScreen(
                userId = "video-lessons-empty-search-test-user",
                onBack = {},
            )
        }

        composeRule.onNodeWithText("Buscar assunto ou aula").performTextInput("assunto inexistente")
        composeRule.onNodeWithText("Nenhuma aula encontrada").assertIsDisplayed()
        composeRule.onAllNodesWithText("Nenhuma aula encontrada").assertCountEquals(1)
        composeRule.onNodeWithText("Tente outro termo ou selecione outra disciplina.").assertIsDisplayed()
        composeRule.onAllNodesWithText("Nenhuma aula encontrada para esse filtro.").assertCountEquals(0)

        composeRule.onNodeWithText("Limpar filtros").performClick()
        composeRule.onNodeWithText("Classes de palavras para concursos").assertIsDisplayed()
        composeRule.onAllNodesWithText("Nenhuma aula encontrada").assertCountEquals(0)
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
    fun retriesRemoteCatalogAfterInitialLoadFailure() {
        var catalogCalls = 0
        val repository =
            object : StudyVideoLessonsRepository {
                override suspend fun getLessons(): List<NativeVideoLesson> {
                    catalogCalls += 1
                    if (catalogCalls == 1) {
                        throw IllegalStateException("Falha temporária ao carregar videoaulas.")
                    }
                    return listOf(
                        NativeVideoLesson(
                            id = "retried-lesson",
                            title = "Aula recuperada após nova tentativa",
                            subject = "Direito Penal",
                            topic = "Crimes contra a administração",
                            channel = "Canal de concursos",
                            videoId = "abcdefghijk",
                        ),
                    )
                }

                override suspend fun getProgress() = emptyList<NativeVideoLessonProgress>()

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
                userId = "video-lessons-retry-test-user",
                repository = repository,
                onBack = {},
            )
        }

        composeRule.onNodeWithText("Falha temporária ao carregar videoaulas.").assertIsDisplayed()
        composeRule.onNodeWithText("Tentar novamente").performClick()
        composeRule.waitUntil(5_000) {
            composeRule
                .onAllNodesWithText("Aula recuperada após nova tentativa")
                .fetchSemanticsNodes()
                .isNotEmpty()
        }

        assertTrue(catalogCalls == 2)
        composeRule.onAllNodesWithText("Falha temporária ao carregar videoaulas.").assertCountEquals(0)
    }

    @Test
    fun pendingVideoProgressSerializationPreservesExplicitUnwatchValues() {
        val pending =
            mapOf(
                "abcdefghijk" to true,
                "12345678901" to false,
            )

        assertEquals(
            pending,
            decodePendingVideoLessonProgress(encodePendingVideoLessonProgress(pending)),
        )
        assertEquals(
            mapOf("abcdefghijk" to false),
            decodePendingVideoLessonProgress(
                """{"abcdefghijk":false,"short":true,"12345678901":"true"}""",
            ),
        )
    }

    @Test
    fun pendingOfflineProgressOverridesTheOlderServerSnapshot() {
        val lessons =
            listOf(
                NativeStudyVideoLesson(
                    id = "lesson-one",
                    title = "Aula um",
                    subject = "Direito Penal",
                    topic = "Tema um",
                    channel = "Canal",
                    videoId = "abcdefghijk",
                ),
                NativeStudyVideoLesson(
                    id = "lesson-two",
                    title = "Aula dois",
                    subject = "Direito Penal",
                    topic = "Tema dois",
                    channel = "Canal",
                    videoId = "12345678901",
                ),
            )
        val serverProgress =
            listOf(
                NativeVideoLessonProgress(videoId = "abcdefghijk", watched = true),
                NativeVideoLessonProgress(videoId = "12345678901", watched = false),
            )

        assertEquals(
            setOf("lesson-two"),
            mergeVideoLessonWatchedIds(
                lessons,
                serverProgress,
                mapOf("abcdefghijk" to false, "12345678901" to true),
            ),
        )
    }

    @Test
    fun keepsOfflineCompletionWhenTheServerIsStaleAndRetriesThePendingChange() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val preferences =
            instrumentation.targetContext.getSharedPreferences(
                "editalradar_video_lessons",
                Context.MODE_PRIVATE,
            )
        val userId = "offline-progress-sync-test-user"
        val progressKey = "watched:$userId"
        val pendingKey = "pending:$progressKey"
        preferences
            .edit()
            .remove(progressKey)
            .remove(pendingKey)
            .apply()

        var saveAttempts = 0
        var serverWatched = false
        val repository =
            object : StudyVideoLessonsRepository {
                override suspend fun getLessons() =
                    listOf(
                        NativeVideoLesson(
                            id = "offline-lesson",
                            title = "Aula com progresso offline",
                            subject = "Direito Penal",
                            topic = "Crimes contra a administração",
                            channel = "Canal de concursos",
                            videoId = "abcdefghijk",
                        ),
                    )

                override suspend fun getProgress() =
                    listOf(
                        NativeVideoLessonProgress(
                            videoId = "abcdefghijk",
                            watched = serverWatched,
                        ),
                    )

                override suspend fun saveProgress(
                    videoId: String,
                    watched: Boolean?,
                    opened: Boolean,
                    lastPositionSeconds: Int?,
                ) {
                    if (watched != null) {
                        saveAttempts += 1
                        if (saveAttempts <= 2) {
                            throw IllegalStateException("Sem conexão para sincronizar.")
                        }
                        serverWatched = watched
                    }
                }

                override suspend fun searchLessons(
                    query: String,
                    subject: String?,
                    board: String?,
                ) = emptyList<NativeVideoLesson>()
            }

        composeRule.setContent {
            NativeStudyVideoLessonsScreen(
                userId = userId,
                repository = repository,
                onBack = {},
            )
        }
        composeRule.waitUntil(5_000) {
            composeRule
                .onAllNodesWithText("Aula com progresso offline")
                .fetchSemanticsNodes()
                .isNotEmpty()
        }

        composeRule.onNodeWithText("Aula com progresso offline").performClick()
        composeRule.onNodeWithText("Marcar aula como concluída").performClick()
        composeRule.waitUntil(5_000) {
            saveAttempts == 1 &&
                decodePendingVideoLessonProgress(preferences.getString(pendingKey, null))["abcdefghijk"] == true
        }
        composeRule.onNodeWithText("1 de 1 aulas concluídas").assertIsDisplayed()

        composeRule.onNodeWithText("Tentar novamente").performClick()
        composeRule.waitUntil(5_000) { saveAttempts == 2 }
        composeRule.onNodeWithText("1 de 1 aulas concluídas").assertIsDisplayed()
        assertEquals(
            true,
            decodePendingVideoLessonProgress(preferences.getString(pendingKey, null))["abcdefghijk"],
        )

        composeRule.onNodeWithText("Tentar novamente").performClick()
        composeRule.waitUntil(5_000) { saveAttempts == 3 && serverWatched }
        composeRule.onNodeWithText("1 de 1 aulas concluídas").assertIsDisplayed()
        assertTrue(decodePendingVideoLessonProgress(preferences.getString(pendingKey, null)).isEmpty())
        assertTrue(preferences.getStringSet(progressKey, emptySet()).orEmpty().contains("offline-lesson"))
    }

    @Test
    fun playerLoadTimeoutUsesElapsedTimeAndRejectsClockRollback() {
        assertFalse(hasYouTubePlayerLoadTimedOut(1_000L, 25_999L))
        assertTrue(hasYouTubePlayerLoadTimedOut(1_000L, 26_000L))
        assertFalse(hasYouTubePlayerLoadTimedOut(2_000L, 1_999L))
        assertTrue(YOUTUBE_PLAYER_LOAD_TIMEOUT_MS == 25_000L)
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
    fun keepsDefaultWebViewLayerForInlineYouTubeVideoWithoutEnablingFileAccess() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext

        // Android WebView must be constructed, inspected, and destroyed on a thread
        // with a prepared Looper. Instrumentation's main-thread dispatcher provides it.
        instrumentation.runOnMainSync {
            val webView = WebView(context)
            try {
                configureYouTubeWebViewSettings(webView)
                assertTrue(webView.clipToOutline)
                assertTrue(webView.layerType == WebView.LAYER_TYPE_NONE)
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
    fun propagatesCoroutineCancellationInsteadOfReturningFailure() {
        val cancellation = CancellationException("Video lesson screen was disposed")

        val thrown =
            try {
                runBlocking {
                    runCatchingCancellable { throw cancellation }
                }
                null
            } catch (error: CancellationException) {
                error
            }

        assertSame(cancellation, thrown)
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

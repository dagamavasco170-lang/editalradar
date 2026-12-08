package br.com.editalradar.app.study

import android.os.Handler
import android.os.Looper
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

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
                "Se o player não carregar ou o canal bloquear a incorporação, você pode assistir diretamente no YouTube.",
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
    fun generatedYouTubeEmbedReportsProviderPlaybackErrors() {
        val html = youtubeEmbedHtml("jotiPMGFOqo", "Aula de teste")

        assertTrue(html.contains("https://www.youtube.com/iframe_api"))
        assertTrue(html.contains("Carregando vídeo..."))
        assertTrue(html.contains("onReady: hidePlayerStatus"))
        assertTrue(html.contains("onError: event => showPlayerError(event.data)"))
        assertTrue(html.contains("O canal não permite a reprodução deste vídeo incorporado."))
        assertTrue(html.contains("O YouTube não recebeu a identificação necessária do aplicativo."))
        assertTrue(html.contains("O player não respondeu dentro do prazo."))
        assertTrue(html.contains("Tentar novamente"))
        assertTrue(html.contains("window.location.reload()"))
        assertTrue(
            html.contains("referrerpolicy=" + '"' + "strict-origin-when-cross-origin" + '"'),
        )
        assertTrue(youtubeEmbedHtml("invalid", "Aula inválida").isEmpty())
    }

    @Test
    fun generatedYouTubeEmbedShowsTimeoutWhenPlayerNeverBecomesReady() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val pageLoaded = CountDownLatch(1)
        val resultReady = CountDownLatch(1)
        val result = AtomicReference<String?>()
        var webView: WebView? = null

        instrumentation.runOnMainSync {
            val createdWebView = WebView(context)
            configureYouTubeWebViewSettings(createdWebView)
            createdWebView.settings.blockNetworkLoads = true
            createdWebView.webViewClient =
                object : WebViewClient() {
                    override fun onPageFinished(
                        view: WebView,
                        url: String,
                    ) {
                        pageLoaded.countDown()
                    }
                }
            webView = createdWebView
            createdWebView.loadDataWithBaseURL(
                "https://dagamavasco170-lang.github.io/editalradar/",
                youtubeEmbedHtml("jotiPMGFOqo", "Aula de teste", playerReadyTimeoutMs = 150),
                "text/html",
                "UTF-8",
                null,
            )
        }

        try {
            assertTrue(
                "A página local do player não terminou de carregar.",
                pageLoaded.await(5, TimeUnit.SECONDS),
            )
            instrumentation.runOnMainSync {
                Handler(Looper.getMainLooper()).postDelayed(
                    {
                        webView?.evaluateJavascript(
                            "document.getElementById('player-error').style.display + '|' + " +
                                "document.getElementById('player-error-message').textContent",
                        ) { value ->
                            result.set(value)
                            resultReady.countDown()
                        }
                    },
                    500,
                )
            }

            assertTrue(
                "O estado do player não foi retornado pelo WebView.",
                resultReady.await(5, TimeUnit.SECONDS),
            )
            val playerState = result.get().orEmpty()
            assertTrue(
                "A tela de erro não foi exibida após o timeout: $playerState",
                playerState.contains("flex"),
            )
            assertTrue(
                "A mensagem de timeout não foi apresentada: $playerState",
                playerState.contains("O player não respondeu"),
            )
        } finally {
            instrumentation.runOnMainSync {
                webView?.stopLoading()
                webView?.destroy()
            }
        }
    }

    @Test
    fun liveYouTubeEmbedReceivesRefererAndStartsPlaybackOnAndroidWebView() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val pageLoaded = CountDownLatch(1)
        val apiRequested = CountDownLatch(1)
        val playerReady = CountDownLatch(1)
        val playerStarted = CountDownLatch(1)
        val apiReferer = AtomicReference<String?>()
        val playerDiagnostics = AtomicReference<String?>()
        var webView: WebView? = null

        instrumentation.runOnMainSync {
            val createdWebView = WebView(context)
            configureYouTubeWebViewSettings(createdWebView)
            createdWebView.webViewClient =
                object : WebViewClient() {
                    override fun shouldInterceptRequest(
                        view: WebView,
                        request: WebResourceRequest,
                    ): WebResourceResponse? {
                        if (
                            request.url.host.equals("www.youtube.com", ignoreCase = true) &&
                            request.url.path == "/iframe_api"
                        ) {
                            apiReferer.set(
                                request.requestHeaders.entries
                                    .firstOrNull { it.key.equals("Referer", ignoreCase = true) }
                                    ?.value,
                            )
                            apiRequested.countDown()
                        }
                        return super.shouldInterceptRequest(view, request)
                    }

                    override fun onPageFinished(
                        view: WebView,
                        url: String,
                    ) {
                        pageLoaded.countDown()
                    }
                }
            webView = createdWebView
            createdWebView.loadDataWithBaseURL(
                "https://dagamavasco170-lang.github.io/editalradar/",
                youtubeEmbedHtml("t543rgjcTKY", "Controle de constitucionalidade"),
                "text/html",
                "UTF-8",
                null,
            )
        }

        try {
            assertTrue(
                "A página local do player não terminou de carregar.",
                pageLoaded.await(10, TimeUnit.SECONDS),
            )
            assertTrue(
                "A chamada da API do YouTube não foi observada no WebView.",
                apiRequested.await(20, TimeUnit.SECONDS),
            )
            val referer = apiReferer.get().orEmpty()
            assertTrue(
                "A solicitação da API do YouTube não recebeu o Referer HTTPS esperado: $referer",
                referer.startsWith("https://dagamavasco170-lang.github.io/editalradar/"),
            )

            val handler = Handler(Looper.getMainLooper())
            val readyDeadline = System.currentTimeMillis() + 25_000
            val readyPoller =
                object : Runnable {
                    override fun run() {
                        val currentWebView = webView ?: return
                        currentWebView.evaluateJavascript(
                            "Boolean(window.__editalRadarYouTube && " +
                                "(window.__editalRadarYouTube.playerReady || " +
                                "window.__editalRadarYouTube.errorCode !== null))",
                        ) { value ->
                            if (value == "true") {
                                playerReady.countDown()
                            } else if (System.currentTimeMillis() < readyDeadline) {
                                handler.postDelayed(this, 250)
                            } else {
                                playerReady.countDown()
                            }
                        }
                    }
                }
            instrumentation.runOnMainSync { handler.post(readyPoller) }

            assertTrue(
                "O YouTube não respondeu com onReady/onError dentro do prazo.",
                playerReady.await(30, TimeUnit.SECONDS),
            )
            val readyStateLatch = CountDownLatch(1)
            instrumentation.runOnMainSync {
                webView?.evaluateJavascript(
                    "JSON.stringify(window.__editalRadarYouTube || null)",
                ) { value ->
                    playerDiagnostics.set(value)
                    readyStateLatch.countDown()
                }
            }
            assertTrue(readyStateLatch.await(5, TimeUnit.SECONDS))
            val diagnosticsAfterReady = playerDiagnostics.get().orEmpty()
            assertTrue(
                "A API IFrame não inicializou no Android: $diagnosticsAfterReady",
                diagnosticsAfterReady.contains("\"apiLoaded\":true"),
            )
            assertTrue(
                "O YouTube retornou um erro de player: $diagnosticsAfterReady",
                diagnosticsAfterReady.contains("\"playerReady\":true"),
            )

            instrumentation.runOnMainSync {
                webView?.evaluateJavascript(
                    "window.__editalRadarYouTubePlayer.playVideo()",
                    null,
                )
                Handler(Looper.getMainLooper()).postDelayed(
                    {
                        webView?.evaluateJavascript(
                            "JSON.stringify(window.__editalRadarYouTube || null)",
                        ) { value ->
                            playerDiagnostics.set(value)
                            playerStarted.countDown()
                        }
                    },
                    8_000,
                )
            }
            assertTrue(
                "O estado de reprodução não foi retornado pelo WebView.",
                playerStarted.await(10, TimeUnit.SECONDS),
            )
            val playbackState = playerDiagnostics.get().orEmpty()
            assertTrue(
                "O vídeo não entrou no estado PLAYING no Android: $playbackState",
                playbackState.contains("\"playerState\":1"),
            )
        } finally {
            instrumentation.runOnMainSync {
                webView?.stopLoading()
                webView?.destroy()
            }
        }
    }

}

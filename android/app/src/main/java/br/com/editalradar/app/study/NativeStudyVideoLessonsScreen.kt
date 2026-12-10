package br.com.editalradar.app.study

import android.app.Activity
import android.content.Context
import android.graphics.Color
import android.net.Uri
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import androidx.webkit.WebViewMediaIntegrityApiStatusConfig
import br.com.editalradar.app.YouTubeEmbedNavigationPolicy
import kotlinx.coroutines.launch
import java.util.concurrent.ConcurrentHashMap

private const val YOUTUBE_WEBVIEW_LOG_TAG = "EditalRadarYouTube"
internal const val YOUTUBE_ANDROID_APP_REFERRER = "https://br.com.editalradar.app/"
private const val YOUTUBE_ANDROID_APP_ORIGIN = "https://br.com.editalradar.app"

private data class NativeStudyVideoLesson(
    val id: String,
    val title: String,
    val subject: String,
    val topic: String,
    val channel: String,
    val videoId: String,
)

private val nativeStudyVideoLessons =
    listOf(
        NativeStudyVideoLesson(
            id = "portugues-classes-palavras",
            title = "Classes de palavras para concursos",
            subject = "Língua Portuguesa",
            topic = "Classes de palavras",
            channel = "Gran Cursos Online",
            videoId = "jotiPMGFOqo",
        ),
        NativeStudyVideoLesson(
            id = "portugues-ortografia",
            title = "Ortografia e acentuação para concursos",
            subject = "Língua Portuguesa",
            topic = "Ortografia e acentuação",
            channel = "Gran Cursos Online",
            videoId = "gqWbTbLPAqA",
        ),
        NativeStudyVideoLesson(
            id = "constitucional-controle",
            title = "Controle de constitucionalidade",
            subject = "Direito Constitucional",
            topic = "Controle de constitucionalidade",
            channel = "Gran Cursos Online",
            videoId = "t543rgjcTKY",
        ),
        NativeStudyVideoLesson(
            id = "administrativo-principios",
            title = "Introdução, fontes e princípios fundamentais",
            subject = "Direito Administrativo",
            topic = "Princípios da Administração Pública",
            channel = "Gran Cursos Online",
            videoId = "0zfRw4BUZ64",
        ),
        NativeStudyVideoLesson(
            id = "raciocinio-proposicoes",
            title = "Raciocinando com lógica: proposições simples",
            subject = "Raciocínio lógico",
            topic = "Proposições lógicas",
            channel = "Gran Cursos Online",
            videoId = "I9wxbS6cf4U",
        ),
        NativeStudyVideoLesson(
            id = "informatica-cargos-fiscais",
            title = "Informática para concursos: quiz de revisão",
            subject = "Informática",
            topic = "Sistemas, Office, internet e segurança",
            channel = "Gran Cursos Online",
            videoId = "9JWecADMoe0",
        ),
    )

@Suppress("ktlint:standard:function-naming")
@Composable
fun NativeStudyVideoLessonsScreen(
    userId: String?,
    repository: StudyVideoLessonsRepository? = null,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val uriHandler = LocalUriHandler.current
    val preferences =
        remember(context) {
            context.getSharedPreferences(
                "editalradar_video_lessons",
                Context.MODE_PRIVATE,
            )
        }
    val progressKey =
        remember(userId) {
            "watched:" + (userId?.take(128)?.takeIf(String::isNotBlank) ?: "visitor")
        }
    var watchedIds by remember(progressKey) {
        mutableStateOf(
            preferences.getStringSet(progressKey, mutableSetOf()).orEmpty().toSet(),
        )
    }
    var lessons by remember { mutableStateOf(nativeStudyVideoLessons) }
    var selectedSubject by remember { mutableStateOf("Todas") }
    var searchQuery by remember { mutableStateOf("") }
    var isLoadingCatalog by remember { mutableStateOf(repository != null) }
    var isSearching by remember { mutableStateOf(false) }
    var remoteError by remember { mutableStateOf<String?>(null) }
    val coroutineScope = rememberCoroutineScope()

    LaunchedEffect(repository, userId) {
        if (repository == null) return@LaunchedEffect
        isLoadingCatalog = true
        runCatching { repository.getLessons() }
            .onSuccess { remoteLessons ->
                if (remoteLessons.isNotEmpty()) {
                    lessons =
                        remoteLessons.map { lesson ->
                            NativeStudyVideoLesson(
                                id = lesson.id,
                                title = lesson.title,
                                subject = lesson.subject,
                                topic = lesson.topic,
                                channel = lesson.channel,
                                videoId = lesson.videoId,
                            )
                        }
                }
            }.onFailure { remoteError = it.message ?: "Não foi possível carregar o catálogo." }
        runCatching { repository.getProgress() }
            .onSuccess { progress ->
                val watchedVideoIds = progress.filter { it.watched }.map { it.videoId }.toSet()
                watchedIds = lessons.filter { it.videoId in watchedVideoIds }.map { it.id }.toSet()
                preferences.edit().putStringSet(progressKey, watchedIds.toMutableSet()).apply()
            }.onFailure {
                remoteError = it.message ?: "Não foi possível sincronizar o progresso."
            }
        isLoadingCatalog = false
    }
    val lastLessonKey = "last:$progressKey"
    var lastLessonId by remember(progressKey) {
        mutableStateOf(preferences.getString(lastLessonKey, null))
    }
    var selectedLessonId by remember(progressKey) { mutableStateOf<String?>(null) }

    val subjects =
        listOf("Todas") + lessons.map { it.subject }.distinct()
    val selectedLesson =
        lessons.firstOrNull { it.id == selectedLessonId }
    val lastLesson = lessons.firstOrNull { it.id == lastLessonId }
    val normalizedSearch = searchQuery.trim()
    val filteredLessons =
        lessons.filter { lesson ->
            val matchesSubject =
                selectedSubject == "Todas" || lesson.subject == selectedSubject
            val searchable =
                listOf(lesson.title, lesson.subject, lesson.topic, lesson.channel)
                    .joinToString(" ")
            matchesSubject &&
                (
                    normalizedSearch.isBlank() ||
                        searchable.contains(normalizedSearch, ignoreCase = true)
                )
        }

    fun toggleWatched(lessonId: String) {
        val updated = watchedIds.toMutableSet()
        if (!updated.add(lessonId)) updated.remove(lessonId)
        watchedIds = updated
        preferences.edit().putStringSet(progressKey, updated.toMutableSet()).apply()
        coroutineScope.launch {
            val videoId = lessons.firstOrNull { it.id == lessonId }?.videoId
            if (videoId != null) {
                runCatching { repository?.saveProgress(videoId, watched = lessonId in updated) }
                    .onFailure { remoteError = it.message ?: "O progresso será mantido neste dispositivo." }
            }
        }
    }

    Column(
        modifier =
            modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .background(MaterialTheme.colorScheme.background)
                .padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Videoaulas",
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.semantics { heading() },
                )
                Text(
                    text = "Assista sem sair do EditalRadar",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            TextButton(onClick = onBack) {
                Text("Voltar")
            }
        }

        Text(
            text = "${watchedIds.size} de ${lessons.size} aulas concluídas",
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.primary,
        )

        LazyColumn(
            modifier = Modifier.weight(1f).fillMaxWidth(),
            contentPadding = PaddingValues(bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (selectedLesson != null) {
                item(key = "selected-video-${selectedLesson.videoId}-${selectedLesson.title}") {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        NativeYouTubePlayer(lesson = selectedLesson)
                        Text(
                            text = selectedLesson.title,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            text = "${selectedLesson.subject} • ${selectedLesson.topic}",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Text(
                            text = "Canal: ${selectedLesson.channel}",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Text(
                            text =
                                "Se o YouTube solicitar login ou uma verificação, ou o player não carregar, " +
                                    "abra esta aula diretamente no YouTube.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        TextButton(
                            onClick = {
                                uriHandler.openUri(
                                    "https://www.youtube.com/watch?v=" + selectedLesson.videoId,
                                )
                            },
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text("Abrir esta aula no YouTube")
                        }
                        Button(
                            onClick = { toggleWatched(selectedLesson.id) },
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text(
                                if (selectedLesson.id in watchedIds) {
                                    "Desmarcar aula concluída"
                                } else {
                                    "Marcar aula como concluída"
                                },
                            )
                        }
                    }
                }
            } else {
                item(key = "video-empty-state") {
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(14.dp),
                        color = MaterialTheme.colorScheme.surfaceVariant,
                    ) {
                        Column(
                            modifier = Modifier.padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text(
                                text = "Escolha uma aula para começar",
                                fontWeight = FontWeight.SemiBold,
                            )
                            Text(
                                text = "O player será exibido nesta tela.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            if (lastLesson != null) {
                                Button(
                                    onClick = { selectedLessonId = lastLesson.id },
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    Text("Continuar última aula: ${lastLesson.title}")
                                }
                            }
                        }
                    }
                }
            }

            item(key = "video-filters") {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = searchQuery,
                        onValueChange = { searchQuery = it },
                        label = { Text("Buscar assunto ou aula") },
                        modifier = Modifier.fillMaxWidth(),
                        singleLine = true,
                    )
                    if (repository != null) {
                        Button(
                            onClick = {
                                coroutineScope.launch {
                                    isSearching = true
                                    runCatching { repository.searchLessons(searchQuery) }
                                        .onSuccess { results ->
                                            val mapped =
                                                results.map { lesson ->
                                                    NativeStudyVideoLesson(
                                                        id = lesson.id,
                                                        title = lesson.title,
                                                        subject = lesson.subject,
                                                        topic = lesson.topic,
                                                        channel = lesson.channel,
                                                        videoId = lesson.videoId,
                                                    )
                                                }
                                            lessons = (lessons + mapped).distinctBy { it.videoId }
                                            remoteError = null
                                        }.onFailure { remoteError = it.message ?: "Busca indisponível." }
                                    isSearching = false
                                }
                            },
                            enabled = !isSearching && searchQuery.trim().length >= 2,
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text(if (isSearching) "Buscando..." else "Buscar mais aulas")
                        }
                    }
                    if (isLoadingCatalog) Text("Carregando catálogo...")
                    remoteError?.let { message ->
                        Text(
                            text = message,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.error,
                        )
                    }
                    LazyRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        items(subjects, key = { it }) { subject ->
                            FilterChip(
                                selected = selectedSubject == subject,
                                onClick = { selectedSubject = subject },
                                label = { Text(subject) },
                            )
                        }
                    }
                }
            }

            items(filteredLessons, key = { it.id }) { lesson ->
                Card(
                    modifier =
                        Modifier
                            .fillMaxWidth()
                            .clickable {
                                selectedLessonId = lesson.id
                                lastLessonId = lesson.id
                                preferences.edit().putString(lastLessonKey, lesson.id).apply()
                                coroutineScope.launch {
                                    runCatching { repository?.saveProgress(lesson.videoId, opened = true) }
                                        .onFailure { remoteError = it.message ?: "A abertura não foi sincronizada." }
                                }
                            },
                    colors =
                        CardDefaults.cardColors(
                            containerColor = MaterialTheme.colorScheme.surface,
                        ),
                    elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                ) {
                    Row(
                        modifier = Modifier.padding(14.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text(
                                text = "${lesson.subject} • ${lesson.topic}",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.primary,
                            )
                            Text(
                                text = lesson.title,
                                style = MaterialTheme.typography.bodyLarge,
                                fontWeight = FontWeight.SemiBold,
                            )
                            Text(
                                text = lesson.channel,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Text(
                            text = if (lesson.id in watchedIds) "Concluída" else "Assistir",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.primary,
                        )
                    }
                }
            }

            if (filteredLessons.isEmpty()) {
                item(key = "video-no-results") {
                    Text(
                        text = "Nenhuma aula encontrada para esse filtro.",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(12.dp),
                    )
                }
            }
        }
    }
}

@Suppress("ktlint:standard:function-naming")
@Composable
private fun NativeYouTubePlayer(lesson: NativeStudyVideoLesson) {
    val context = LocalContext.current
    val activity = remember(context) { context.findActivity() }
    var playerError by remember(lesson.videoId) { mutableStateOf<String?>(null) }
    val loggedYouTubeHosts =
        remember(lesson.videoId) {
            ConcurrentHashMap.newKeySet<String>()
        }
    val webView =
        remember(lesson.videoId, lesson.title) {
            val createdWebView = WebView(context)
            // Keep WebView's default hardware-accelerated composition. Forcing a
            // separate hardware layer on the WebView can flatten/occlude the
            // HTML5 video surface on some Android/Compose combinations.
            createdWebView.getSettings().setAllowContentAccess(false)
            createdWebView
        }
    webView.getSettings().setAllowContentAccess(false)

    DisposableEffect(webView, lesson.videoId, lesson.title) {
        webView.setBackgroundColor(Color.BLACK)
        configureYouTubeWebViewSettings(webView)
        webView.getSettings().setAllowContentAccess(false)
        webView.webViewClient =
            object : WebViewClient() {
                override fun onPageFinished(
                    view: WebView,
                    url: String,
                ) {
                    super.onPageFinished(view, url)
                    Log.i(
                        YOUTUBE_WEBVIEW_LOG_TAG,
                        "YouTube embed page finished: video=${lesson.videoId}",
                    )
                    view.evaluateJavascript(
                        "(function(){var t=(document.body&&document.body.innerText||'').toLowerCase();" +
                            "return t.includes('sign in to confirm')&&t.includes('not a bot');})()",
                    ) { result ->
                        if (isYouTubeBotVerificationRequired(result)) {
                            Log.w(
                                YOUTUBE_WEBVIEW_LOG_TAG,
                                "YouTube bot verification required: video=${lesson.videoId}",
                            )
                            playerError =
                                "O YouTube solicitou uma verificação de segurança. " +
                                "Abra esta aula diretamente no YouTube para continuar."
                        }
                    }
                }

                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse? {
                    val host =
                        request.url.host
                            .orEmpty()
                            .lowercase()
                    val isYouTubeResource =
                        host.endsWith("youtube.com") ||
                            host.endsWith("youtube-nocookie.com") ||
                            host.endsWith("googlevideo.com") ||
                            host.endsWith("ytimg.com")
                    if (isYouTubeResource && loggedYouTubeHosts.add(host)) {
                        val referer =
                            request.requestHeaders.entries
                                .firstOrNull { it.key.equals("Referer", ignoreCase = true) }
                                ?.value
                        val refererHost = referer?.let { Uri.parse(it).host } ?: "missing"
                        Log.d(
                            YOUTUBE_WEBVIEW_LOG_TAG,
                            "YouTube resource request: host=$host method=${request.method} " +
                                "refererHost=$refererHost",
                        )
                    }
                    return super.shouldInterceptRequest(view, request)
                }

                // The allowlist remains strict for the main frame; nested YouTube player
                // frames must be allowed to reach the provider's playback hosts.
                // YouTubeEmbedNavigationPolicy.allowsFrameNavigation validates the embed URL.
                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest,
                ): Boolean =
                    YouTubeEmbedNavigationPolicy.shouldOverrideUrlLoading(
                        isForMainFrame = request.isForMainFrame,
                        rawUrl = request.url.toString(),
                    )

                override fun onReceivedError(
                    view: WebView,
                    request: WebResourceRequest,
                    error: WebResourceError,
                ) {
                    super.onReceivedError(view, request, error)
                    val host = request.url.host.orEmpty()
                    Log.w(
                        YOUTUBE_WEBVIEW_LOG_TAG,
                        "Resource load failed: host=$host code=${error.errorCode} " +
                            "description=${error.description} mainFrame=${request.isForMainFrame}",
                    )
                    if (request.isForMainFrame) {
                        playerError =
                            "Não foi possível carregar o player. Verifique sua conexão e tente novamente."
                    }
                }

                override fun onReceivedHttpError(
                    view: WebView,
                    request: WebResourceRequest,
                    errorResponse: WebResourceResponse,
                ) {
                    super.onReceivedHttpError(view, request, errorResponse)
                    val host = request.url.host.orEmpty()
                    Log.w(
                        YOUTUBE_WEBVIEW_LOG_TAG,
                        "Resource HTTP error: host=$host status=${errorResponse.statusCode} " +
                            "reason=${errorResponse.reasonPhrase} mainFrame=${request.isForMainFrame}",
                    )
                    if (
                        request.isForMainFrame ||
                        host.endsWith("youtube.com") ||
                        host.endsWith("youtube-nocookie.com") ||
                        host.endsWith("googlevideo.com")
                    ) {
                        playerError =
                            "O YouTube não conseguiu carregar esta videoaula neste dispositivo."
                    }
                }
            }
        val fullscreenController = YouTubeFullscreenController(activity)

        webView.webChromeClient =
            object : WebChromeClient() {
                override fun onShowCustomView(
                    view: View,
                    callback: CustomViewCallback,
                ) {
                    if (fullscreenController.show(view, callback)) {
                        Log.i(YOUTUBE_WEBVIEW_LOG_TAG, "YouTube entered fullscreen")
                    }
                }

                override fun onHideCustomView() {
                    fullscreenController.hide()
                    Log.i(YOUTUBE_WEBVIEW_LOG_TAG, "YouTube exited fullscreen")
                }

                override fun onConsoleMessage(consoleMessage: ConsoleMessage): Boolean {
                    Log.w(
                        YOUTUBE_WEBVIEW_LOG_TAG,
                        "JavaScript console ${consoleMessage.messageLevel()}: " +
                            "${consoleMessage.message()} (line ${consoleMessage.lineNumber()})",
                    )
                    return true
                }
            }
        youtubeEmbedUrl(lesson.videoId)?.let { embedUrl ->
            webView.loadUrl(
                embedUrl,
                youtubeEmbedHeaders(),
            )
        }

        onDispose {
            fullscreenController.dispose()
            webView.webChromeClient = null
            webView.stopLoading()
            (webView.parent as? ViewGroup)?.removeView(webView)
            webView.destroy()
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (playerError == null) {
            AndroidView(
                factory = { webView },
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = 200.dp)
                        .aspectRatio(16f / 9f),
            )
        }
        playerError?.let { message ->
            Text(
                text = message,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
            )
        }
    }
}

internal class YouTubeFullscreenController(
    private val activity: Activity?,
) {
    private var fullscreenView: View? = null
    private var fullscreenCallback: WebChromeClient.CustomViewCallback? = null
    private var previousSystemUiVisibility: Int? = null
    private var previousWindowFullscreenFlag: Boolean? = null

    fun show(
        view: View,
        callback: WebChromeClient.CustomViewCallback,
    ): Boolean {
        val window = activity?.window
        val decor = window?.decorView as? ViewGroup
        if (decor == null || fullscreenView != null) {
            callback.onCustomViewHidden()
            return false
        }
        (view.parent as? ViewGroup)?.removeView(view)
        previousSystemUiVisibility = decor.systemUiVisibility
        previousWindowFullscreenFlag =
            window.attributes.flags and WindowManager.LayoutParams.FLAG_FULLSCREEN != 0
        view.setBackgroundColor(Color.BLACK)
        decor.addView(
            view,
            ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )
        decor.systemUiVisibility =
            (
                View.SYSTEM_UI_FLAG_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                    View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            )
        window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
        fullscreenView = view
        fullscreenCallback = callback
        return true
    }

    fun hide() {
        val activeView = fullscreenView ?: return
        (activeView.parent as? ViewGroup)?.removeView(activeView)
        fullscreenView = null
        fullscreenCallback?.onCustomViewHidden()
        fullscreenCallback = null
        restoreWindowState()
    }

    fun dispose() {
        if (fullscreenView != null) hide() else restoreWindowState()
    }

    private fun restoreWindowState() {
        val window = activity?.window
        previousSystemUiVisibility?.let { visibility ->
            window?.decorView?.systemUiVisibility = visibility
        }
        previousSystemUiVisibility = null
        previousWindowFullscreenFlag?.let { wasFullscreen ->
            if (wasFullscreen) {
                window?.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
            } else {
                window?.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
            }
        }
        previousWindowFullscreenFlag = null
    }
}

internal fun isYouTubeBotVerificationRequired(evaluatedResult: String?): Boolean = evaluatedResult == "true"

internal fun youtubeEmbedUrl(videoId: String): String? {
    if (!videoId.matches(Regex("[A-Za-z0-9_-]{11}"))) return null
    return "https://www.youtube.com/embed/$videoId?playsinline=1&rel=0"
}

internal fun youtubeEmbedHeaders(): Map<String, String> = mapOf("Referer" to YOUTUBE_ANDROID_APP_REFERRER)

internal fun configureYouTubeWebViewSettings(webView: WebView) {
    configureYouTubeMediaIntegrity(webView)
    webView.settings.javaScriptEnabled = true
    webView.settings.domStorageEnabled = true
    webView.settings.mediaPlaybackRequiresUserGesture = false
    webView.settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
    webView.settings.allowFileAccess = false
    webView.getSettings().setAllowContentAccess(false)
    webView.settings.javaScriptCanOpenWindowsAutomatically = false
    webView.settings.setSupportMultipleWindows(false)
    CookieManager.getInstance().setAcceptCookie(true)
    CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)
}

/**
 * YouTube uses WebView Media Integrity to verify the embedding Android app.
 * Keep the API enabled with app identity sharing; this is also AndroidX's
 * documented default, but setting it explicitly prevents an app-level opt-out
 * from silently disabling the signal YouTube expects.
 */
internal fun configureYouTubeMediaIntegrity(webView: WebView): Boolean {
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEBVIEW_MEDIA_INTEGRITY_API_STATUS)) {
        Log.w(
            YOUTUBE_WEBVIEW_LOG_TAG,
            "WebView Media Integrity API status feature is not supported by this WebView",
        )
        return false
    }

    return runCatching {
        val config =
            WebViewMediaIntegrityApiStatusConfig
                .Builder(
                    WebViewMediaIntegrityApiStatusConfig.WEBVIEW_MEDIA_INTEGRITY_API_ENABLED,
                ).build()
        WebSettingsCompat.setWebViewMediaIntegrityApiStatus(webView.settings, config)
        val effectiveConfig = WebSettingsCompat.getWebViewMediaIntegrityApiStatus(webView.settings)
        val enabledWithIdentity =
            effectiveConfig.defaultStatus ==
                WebViewMediaIntegrityApiStatusConfig.WEBVIEW_MEDIA_INTEGRITY_API_ENABLED
        Log.i(
            YOUTUBE_WEBVIEW_LOG_TAG,
            "WebView Media Integrity API configured: enabledWithAppIdentity=$enabledWithIdentity",
        )
        enabledWithIdentity
    }.getOrElse { error ->
        Log.w(YOUTUBE_WEBVIEW_LOG_TAG, "Unable to configure WebView Media Integrity API", error)
        false
    }
}

private tailrec fun Context.findActivity(): Activity? =
    when (this) {
        is Activity -> this
        is android.content.ContextWrapper -> baseContext.findActivity()
        else -> null
    }

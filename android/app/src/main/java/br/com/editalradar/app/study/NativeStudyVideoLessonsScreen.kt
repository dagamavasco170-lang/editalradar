package br.com.editalradar.app.study

import android.content.Context
import android.net.Uri
import android.util.Log
import android.view.ViewGroup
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
import androidx.compose.foundation.layout.padding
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
import br.com.editalradar.app.YouTubeEmbedNavigationPolicy
import kotlinx.coroutines.launch
import java.util.concurrent.ConcurrentHashMap
import android.graphics.Color as AndroidColor

private const val YOUTUBE_WEBVIEW_LOG_TAG = "EditalRadarYouTube"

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
                                "Se o player não carregar ou o canal bloquear a incorporação, " +
                                    "você pode assistir diretamente no YouTube.",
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
    val uriHandler = LocalUriHandler.current
    var playerError by remember(lesson.videoId) { mutableStateOf<String?>(null) }
    val loggedYouTubeHosts =
        remember(lesson.videoId) {
            ConcurrentHashMap.newKeySet<String>()
        }
    val webView =
        remember(lesson.videoId, lesson.title) {
            val createdWebView = WebView(context)
            createdWebView.getSettings().setAllowContentAccess(false)
            createdWebView
        }
    webView.getSettings().setAllowContentAccess(false)

    DisposableEffect(webView, lesson.videoId, lesson.title) {
        webView.setBackgroundColor(AndroidColor.BLACK)
        configureYouTubeWebViewSettings(webView)
        webView.getSettings().setAllowContentAccess(false)
        webView.webViewClient =
            object : WebViewClient() {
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
        webView.webChromeClient =
            object : WebChromeClient() {
                override fun onConsoleMessage(consoleMessage: ConsoleMessage): Boolean {
                    Log.w(
                        YOUTUBE_WEBVIEW_LOG_TAG,
                        "JavaScript console ${consoleMessage.messageLevel()}: " +
                            "${consoleMessage.message()} (line ${consoleMessage.lineNumber()})",
                    )
                    return true
                }
            }
        webView.loadDataWithBaseURL(
            "https://dagamavasco170-lang.github.io/editalradar/",
            youtubeEmbedHtml(lesson.videoId, lesson.title),
            "text/html",
            "UTF-8",
            null,
        )

        onDispose {
            webView.stopLoading()
            (webView.parent as? ViewGroup)?.removeView(webView)
            webView.destroy()
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        AndroidView(
            factory = { webView },
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 200.dp)
                    .aspectRatio(16f / 9f),
        )
        playerError?.let { message ->
            Text(
                text = message,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
            )
            TextButton(
                onClick = {
                    uriHandler.openUri("https://www.youtube.com/watch?v=" + lesson.videoId)
                },
            ) {
                Text("Abrir esta aula no YouTube")
            }
        }
    }
}

internal fun youtubeEmbedHtml(
    videoId: String,
    title: String,
    playerReadyTimeoutMs: Int = 15_000,
): String {
    if (!videoId.matches(Regex("[A-Za-z0-9_-]{11}"))) return ""
    require(playerReadyTimeoutMs > 0)
    val safeTitle =
        title
            .replace("&", "&amp;")
            .replace("\"", "&quot;")
            .replace("<", "&lt;")
    return buildString {
        appendLine("<!doctype html>")
        appendLine("<html>")
        appendLine("  <head>")
        appendLine(
            """    <meta name="viewport" content="width=device-width, initial-scale=1.0">""",
        )
        appendLine("    <style>")
        appendLine(
            "      html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #000; }",
        )
        appendLine("      body { position: relative; overflow: hidden; }")
        appendLine("      iframe { border: 0; width: 100%; height: 100%; }")
        appendLine(
            "      #player-status, #player-error { position: absolute; z-index: 2; inset: 0; " +
                "padding: 16px; box-sizing: border-box; color: #fff; font: 14px sans-serif; " +
                "align-items: center; justify-content: center; text-align: center; }",
        )
        appendLine("      #player-status { display: flex; flex-direction: column; gap: 12px; background: #101010; pointer-events: none; }")
        appendLine(
            "      #player-status button { pointer-events: auto; border: 0; border-radius: 24px; padding: 12px 20px; " +
                "min-height: 44px; color: #171717; background: #fff; font: 600 14px sans-serif; }",
        )
        appendLine(
            "      #player-error { display: none; flex-direction: column; gap: 12px; background: #161616; font-size: 16px; }",
        )
        appendLine(
            "      #player-retry { border: 0; border-radius: 8px; padding: 10px 14px; " +
                "color: #171717; background: #fff; font: 600 14px sans-serif; }",
        )
        appendLine("    </style>")
        appendLine("  </head>")
        appendLine("  <body>")
        appendLine(
            "    <div id=\"player-status\" role=\"status\" aria-live=\"polite\">Carregando vídeo...</div>",
        )
        appendLine(
            "    <div id=\"player-error\" role=\"alert\" aria-live=\"assertive\">" +
                "<p id=\"player-error-message\"></p>" +
                "<button id=\"player-retry\" type=\"button\">Tentar novamente</button></div>",
        )
        appendLine("    <iframe")
        appendLine("      id=\"youtube-player\"")
        appendLine(
            """      src="https://www.youtube-nocookie.com/embed/$videoId?enablejsapi=1&amp;origin=https%3A%2F%2Fdagamavasco170-lang.github.io&amp;playsinline=1&amp;rel=0"""",
        )
        appendLine("""      title="$safeTitle"""")
        appendLine(
            """      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"""",
        )
        appendLine("""      referrerpolicy="strict-origin-when-cross-origin"""")
        appendLine("      allowfullscreen>")
        appendLine("    </iframe>")
        appendLine("    <script>")
        appendLine(
            "      window.__editalRadarYouTube = { apiLoaded: false, playerReady: false, " +
                "errorCode: null, playerState: null };",
        )
        appendLine("      const statusBox = document.getElementById('player-status');")
        appendLine("      const errorBox = document.getElementById('player-error');")
        appendLine("      const errorMessage = document.getElementById('player-error-message');")
        appendLine("      const retryButton = document.getElementById('player-retry');")
        appendLine("      let playerReadyTimer = 0;")
        appendLine("      function hidePlayerStatus() {")
        appendLine("        window.clearTimeout(playerReadyTimer);")
        appendLine("        statusBox.style.display = 'none';")
        appendLine("      }")
        appendLine("      function setPlayerStatus(message, actionLabel) {")
        appendLine("        statusBox.textContent = '';")
        appendLine("        const label = document.createElement('span');")
        appendLine("        label.textContent = message;")
        appendLine("        statusBox.appendChild(label);")
        appendLine("        if (actionLabel) {")
        appendLine("          const action = document.createElement('button');")
        appendLine("          action.type = 'button';")
        appendLine("          action.textContent = actionLabel;")
        appendLine("          action.style.pointerEvents = 'auto';")
        appendLine("          action.addEventListener('click', () => {")
        appendLine("            console.info('YouTube play button tapped');")
        appendLine("            window.__editalRadarYouTubePlayer.playVideo();")
        appendLine("          });")
        appendLine("          statusBox.appendChild(action);")
        appendLine("        }")
        appendLine("        statusBox.style.background = 'rgba(16, 16, 16, 0.72)';")
        appendLine("        statusBox.style.display = 'flex';")
        appendLine("      }")
        appendLine("      function showPlayerError(code) {")
        appendLine("        console.error('YouTube player error: ' + code);")
        appendLine("        const messages = {")
        appendLine("          2: 'O identificador desta aula é inválido.',")
        appendLine("          5: 'O player HTML5 não conseguiu reproduzir este vídeo.',")
        appendLine("          100: 'Este vídeo foi removido ou está privado.',")
        appendLine("          101: 'O canal não permite a reprodução deste vídeo incorporado.',")
        appendLine("          150: 'O canal não permite a reprodução deste vídeo incorporado.',")
        appendLine(
            "          153: 'O YouTube não recebeu a identificação necessária do aplicativo. " +
                "Atualize o app ou abra a aula diretamente.',",
        )
        appendLine(
            "          timeout: 'O player não respondeu dentro do prazo. Verifique sua conexão, " +
                "tente novamente ou abra a aula diretamente no YouTube.',",
        )
        appendLine(
            "          'api-load': 'Não foi possível acessar o player oficial do YouTube. " +
                "Verifique sua conexão ou abra a aula diretamente.',",
        )
        appendLine("        };")
        appendLine("        const permanentEmbedError = code === 101 || code === 150;")
        appendLine(
            "        retryButton.style.display = permanentEmbedError || code === 100 ? " +
                "'none' : 'inline-flex';",
        )
        appendLine(
            "        errorMessage.textContent = messages[code] || " +
                "'Não foi possível reproduzir esta aula incorporada.';",
        )
        appendLine("        if (permanentEmbedError) {")
        appendLine(
            "          errorMessage.textContent += ' Toque em \\\"Abrir esta aula no YouTube\\\" abaixo do player.';",
        )
        appendLine("        }")
        appendLine("        window.clearTimeout(playerReadyTimer);")
        appendLine("        statusBox.style.display = 'none';")
        appendLine("        errorBox.style.display = 'flex';")
        appendLine("      }")
        appendLine("      retryButton.addEventListener('click', () => window.location.reload());")
        appendLine(
            "      playerReadyTimer = window.setTimeout(() => showPlayerError('timeout'), $playerReadyTimeoutMs);",
        )
        appendLine("      window.onYouTubeIframeAPIReady = function() {")
        appendLine("        window.__editalRadarYouTube.apiLoaded = true;")
        appendLine("        console.info('YouTube IFrame API loaded');")
        appendLine(
            "        window.__editalRadarYouTubePlayer = new YT.Player('youtube-player', { events: " +
                "{ onReady: event => { window.__editalRadarYouTube.playerReady = true; " +
                "window.clearTimeout(playerReadyTimer); " +
                "const data = event.target.getVideoData(); " +
                "console.info('YouTube player ready: video=' + (data.video_id || 'unknown') + " +
                "' state=' + event.target.getPlayerState()); " +
                "setPlayerStatus('Player pronto. Toque no botão para assistir.', 'Reproduzir vídeo'); }, " +
                "onError: event => { window.__editalRadarYouTube.errorCode = event.data; showPlayerError(event.data); }, " +
                "onAutoplayBlocked: event => { window.__editalRadarYouTube.autoplayBlocked = true; " +
                "console.warn('YouTube autoplay blocked'); " +
                "setPlayerStatus('O navegador bloqueou o início automático.', 'Reproduzir vídeo'); }, " +
                "onStateChange: event => { window.__editalRadarYouTube.playerState = event.data; " +
                "console.info('YouTube player state: ' + event.data); " +
                "if (window.__editalRadarYouTube.errorCode !== null) return; " +
                "if (event.data === YT.PlayerState.PLAYING) hidePlayerStatus(); " +
                "else if (event.data === YT.PlayerState.BUFFERING) setPlayerStatus('Carregando vídeo...'); " +
                "else if (event.data === YT.PlayerState.PAUSED) setPlayerStatus('Vídeo pausado.', 'Continuar vídeo'); " +
                "else if (event.data === YT.PlayerState.ENDED) setPlayerStatus('Aula finalizada.'); " +
                "else setPlayerStatus('Player pronto. Toque no botão para assistir.', 'Reproduzir vídeo'); } } });",
        )
        appendLine("      };")
        appendLine("      const api = document.createElement('script');")
        appendLine("      api.src = 'https://www.youtube.com/iframe_api';")
        appendLine("      api.onerror = () => showPlayerError('api-load');")
        appendLine("      document.head.appendChild(api);")
        appendLine("    </script>")
        appendLine("  </body>")
        appendLine("</html>")
    }
}

internal fun configureYouTubeWebViewSettings(webView: WebView) {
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

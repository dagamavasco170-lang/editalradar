package br.com.editalradar.app.study

import android.app.Activity
import android.content.Context
import android.graphics.Color
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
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
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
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
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import androidx.webkit.WebViewMediaIntegrityApiStatusConfig
import br.com.editalradar.app.SafeLogger
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject

internal suspend fun <T> runCatchingCancellable(block: suspend () -> T): Result<T> =
    try {
        Result.success(block())
    } catch (error: CancellationException) {
        throw error
    } catch (error: Throwable) {
        Result.failure(error)
    }

private const val YOUTUBE_WEBVIEW_LOG_TAG = "EditalRadarYouTube"
internal const val YOUTUBE_PLAYER_LOAD_TIMEOUT_MS = 25_000L
internal const val YOUTUBE_ANDROID_APP_REFERRER = "https://br.com.editalradar.app/"
private const val YOUTUBE_ANDROID_APP_ORIGIN = "https://br.com.editalradar.app"

internal data class NativeStudyVideoLesson(
    val id: String,
    val title: String,
    val subject: String,
    val topic: String,
    val channel: String,
    val videoId: String,
)

internal fun decodePendingVideoLessonProgress(serialized: String?): Map<String, Boolean> {
    if (serialized.isNullOrBlank()) return emptyMap()
    return try {
        val payload = JSONObject(serialized)
        buildMap {
            val keys = payload.keys()
            while (keys.hasNext()) {
                val videoId = keys.next()
                val watched = payload.opt(videoId)
                if (VIDEO_ID.matches(videoId) && watched is Boolean) {
                    put(videoId, watched)
                }
            }
        }
    } catch (_: Exception) {
        emptyMap()
    }
}

internal fun encodePendingVideoLessonProgress(progress: Map<String, Boolean>): String =
    JSONObject()
        .apply {
            progress.toSortedMap().forEach { (videoId, watched) ->
                if (VIDEO_ID.matches(videoId)) put(videoId, watched)
            }
        }.toString()

internal fun mergeVideoLessonWatchedIds(
    lessons: List<NativeStudyVideoLesson>,
    serverProgress: List<NativeVideoLessonProgress>,
    pendingProgress: Map<String, Boolean>,
): Set<String> {
    val watchedByVideoId = mutableMapOf<String, Boolean>()
    serverProgress.forEach { progress ->
        if (VIDEO_ID.matches(progress.videoId)) {
            watchedByVideoId[progress.videoId] = progress.watched
        }
    }
    pendingProgress.forEach { (videoId, watched) ->
        if (VIDEO_ID.matches(videoId)) watchedByVideoId[videoId] = watched
    }
    return lessons
        .filter { VIDEO_ID.matches(it.videoId) && watchedByVideoId[it.videoId] == true }
        .mapTo(linkedSetOf()) { it.id }
}

private val VIDEO_ID = Regex("[A-Za-z0-9_-]{11}")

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
            id = "raciocinio-diagramas-logicos-2025",
            title =
                "Concurso Polícia Federal: Gabaritando Raciocínio Lógico | " +
                    "Diagramas Lógicos",
            subject = "Raciocínio lógico",
            topic = "Diagramas lógicos",
            channel = "Gran Cursos Online",
            videoId = "ZV-9m2jVP5M",
        ),
        NativeStudyVideoLesson(
            id = "raciocinio-pf-admin-2025",
            title = "Concurso PF Administrativo: O que estudar em Raciocínio Lógico?",
            subject = "Raciocínio lógico",
            topic = "Lógica proposicional, argumentação e análise combinatória",
            channel = "Gran Cursos Online",
            videoId = "A6FUDaVeyXE",
        ),
        NativeStudyVideoLesson(
            id = "informatica-cargos-fiscais",
            title = "Informática para concursos: quiz de revisão",
            subject = "Informática",
            topic = "Sistemas, Office, internet e segurança",
            channel = "Gran Cursos Online",
            videoId = "9JWecADMoe0",
        ),
        NativeStudyVideoLesson(
            id = "informatica-alego-seguranca-2025",
            title = "Concurso ALEGO: TI | Gestão de Segurança da Informação na Prática",
            subject = "Informática",
            topic = "Gestão de segurança da informação",
            channel = "Gran Cursos Online",
            videoId = "QEINLqgIILE",
        ),
        NativeStudyVideoLesson(
            id = "administrativo-principios-2026",
            title = "Direito Administrativo para Concursos | Princípios da Administração Pública - Teoria Completa",
            subject = "Direito Administrativo",
            topic = "Princípios da Administração Pública",
            channel = "Focus Concursos",
            videoId = "9-W-v3V0Iz8",
        ),
        NativeStudyVideoLesson(
            id = "administrativo-revisando-questoes-2026",
            title = "Revisando por Questões | Direito Administrativo",
            subject = "Direito Administrativo",
            topic =
                "Atos administrativos, poderes da Administração, " +
                    "controle administrativo e responsabilidade civil do Estado",
            channel = "Gran Cursos Online",
            videoId = "xRiLMknWCnc",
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
    val pendingProgressKey = "pending:$progressKey"
    var pendingProgress by remember(pendingProgressKey) {
        mutableStateOf(
            decodePendingVideoLessonProgress(preferences.getString(pendingProgressKey, null)),
        )
    }
    val progressSyncMutex = remember(pendingProgressKey) { Mutex() }
    var lessons by remember { mutableStateOf(nativeStudyVideoLessons) }
    var selectedSubject by remember { mutableStateOf("Todas") }
    var searchQuery by remember { mutableStateOf("") }
    var isLoadingCatalog by remember { mutableStateOf(repository != null) }
    var isSearching by remember { mutableStateOf(false) }
    var remoteError by remember { mutableStateOf<String?>(null) }
    var canRetryRemoteData by remember { mutableStateOf(false) }
    val coroutineScope = rememberCoroutineScope()

    fun persistPendingProgress(updated: Map<String, Boolean>) {
        pendingProgress = updated
        preferences
            .edit()
            .putString(pendingProgressKey, encodePendingVideoLessonProgress(updated))
            .apply()
    }

    suspend fun syncPendingProgress(activeRepository: StudyVideoLessonsRepository): Map<String, Boolean> {
        val syncedProgress = linkedMapOf<String, Boolean>()
        progressSyncMutex.withLock {
            while (true) {
                val pendingEntry = pendingProgress.entries.firstOrNull() ?: break
                try {
                    activeRepository.saveProgress(
                        videoId = pendingEntry.key,
                        watched = pendingEntry.value,
                    )
                    if (pendingProgress[pendingEntry.key] == pendingEntry.value) {
                        persistPendingProgress(pendingProgress - pendingEntry.key)
                        syncedProgress[pendingEntry.key] = pendingEntry.value
                    }
                } catch (error: CancellationException) {
                    throw error
                } catch (error: Exception) {
                    remoteError = error.message ?: "O progresso ficou salvo no dispositivo e será sincronizado depois."
                    canRetryRemoteData = true
                    break
                }
            }
        }
        return syncedProgress
    }

    suspend fun refreshRemoteData() {
        val activeRepository = repository ?: return
        isLoadingCatalog = true
        remoteError = null
        canRetryRemoteData = false
        runCatchingCancellable { activeRepository.getLessons() }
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
            }.onFailure {
                remoteError = it.message ?: "Não foi possível carregar o catálogo."
                canRetryRemoteData = true
            }
        runCatchingCancellable { activeRepository.getProgress() }
            .onSuccess { progress ->
                val syncedProgress = syncPendingProgress(activeRepository)
                val pendingOverrides = syncedProgress + pendingProgress
                watchedIds = mergeVideoLessonWatchedIds(lessons, progress, pendingOverrides)
                preferences.edit().putStringSet(progressKey, watchedIds.toMutableSet()).apply()
            }.onFailure {
                remoteError = it.message ?: "Não foi possível sincronizar o progresso."
                canRetryRemoteData = true
            }
        isLoadingCatalog = false
    }

    LaunchedEffect(repository, userId) {
        refreshRemoteData()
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
        val videoId = lessons.firstOrNull { it.id == lessonId }?.videoId
        val watched = lessonId in updated
        if (repository != null && videoId != null && VIDEO_ID.matches(videoId)) {
            persistPendingProgress(pendingProgress + (videoId to watched))
            coroutineScope.launch {
                syncPendingProgress(repository)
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

        if (selectedLesson != null) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = {
                        context.startActivity(
                            NativeYouTubePlayerActivity.createIntent(
                                context = context,
                                videoId = selectedLesson.videoId,
                                title = selectedLesson.title,
                                subject = selectedLesson.subject,
                                topic = selectedLesson.topic,
                                channel = selectedLesson.channel,
                            ),
                        )
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Assistir no aplicativo")
                }
                Text(
                    text = "A reprodução será aberta em um player nativo do EditalRadar.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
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
        } else {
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
                        text = "Escolha uma aula para abrir o player nativo do aplicativo.",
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

        LazyColumn(
            modifier = Modifier.weight(1f).fillMaxWidth(),
            contentPadding = PaddingValues(bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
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
                                    runCatchingCancellable { repository.searchLessons(searchQuery) }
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
                                            canRetryRemoteData = false
                                        }.onFailure {
                                            remoteError = it.message ?: "Busca indisponível."
                                            canRetryRemoteData = false
                                        }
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
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(
                                text = message,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.error,
                            )
                            if (repository != null && canRetryRemoteData) {
                                OutlinedButton(
                                    onClick = { coroutineScope.launch { refreshRemoteData() } },
                                    enabled = !isLoadingCatalog,
                                ) {
                                    Text(if (isLoadingCatalog) "Atualizando..." else "Tentar novamente")
                                }
                            }
                        }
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

            if (filteredLessons.isEmpty()) {
                item {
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
                                text = "Nenhuma aula encontrada",
                                fontWeight = FontWeight.SemiBold,
                            )
                            Text(
                                text = "Tente outro termo ou selecione outra disciplina.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            TextButton(
                                onClick = {
                                    searchQuery = ""
                                    selectedSubject = "Todas"
                                },
                            ) {
                                Text("Limpar filtros")
                            }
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
                                    runCatchingCancellable { repository?.saveProgress(lesson.videoId, opened = true) }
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

internal fun hasYouTubePlayerLoadTimedOut(
    startedAtMs: Long,
    nowMs: Long,
): Boolean = nowMs >= startedAtMs && nowMs - startedAtMs >= YOUTUBE_PLAYER_LOAD_TIMEOUT_MS

internal fun youtubeEmbedUrl(videoId: String): String? {
    if (!videoId.matches(Regex("[A-Za-z0-9_-]{11}"))) return null
    return "https://www.youtube.com/embed/$videoId?playsinline=1&rel=0"
}

internal fun youtubeEmbedHeaders(): Map<String, String> = mapOf("Referer" to YOUTUBE_ANDROID_APP_REFERRER)

// YouTubeEmbedNavigationPolicy.allowsFrameNavigation validates the embedded player frames.
internal fun configureYouTubeWebViewSettings(webView: WebView) {
    webView.clipToOutline = true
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
        SafeLogger.w(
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
        SafeLogger.i(
            YOUTUBE_WEBVIEW_LOG_TAG,
            "WebView Media Integrity API configured: enabledWithAppIdentity=$enabledWithIdentity",
        )
        enabledWithIdentity
    }.getOrElse { error ->
        SafeLogger.w(YOUTUBE_WEBVIEW_LOG_TAG, "Unable to configure WebView Media Integrity API", error)
        false
    }
}

private tailrec fun Context.findActivity(): Activity? =
    when (this) {
        is Activity -> this
        is android.content.ContextWrapper -> baseContext.findActivity()
        else -> null
    }

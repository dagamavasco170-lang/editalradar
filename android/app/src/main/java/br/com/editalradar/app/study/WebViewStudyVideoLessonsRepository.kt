package br.com.editalradar.app.study

import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONArray
import org.json.JSONObject
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

data class NativeVideoLesson(
    val id: String,
    val title: String,
    val subject: String,
    val topic: String,
    val channel: String,
    val videoId: String,
    val description: String = "",
)

data class NativeVideoLessonProgress(
    val videoId: String,
    val watched: Boolean,
    val lastOpenedAt: String? = null,
    val lastPositionSeconds: Int = 0,
)

interface StudyVideoLessonsRepository {
    suspend fun getLessons(): List<NativeVideoLesson>

    suspend fun getProgress(): List<NativeVideoLessonProgress>

    suspend fun saveProgress(
        videoId: String,
        watched: Boolean? = null,
        opened: Boolean = false,
        lastPositionSeconds: Int? = null,
    )

    suspend fun searchLessons(
        query: String,
        subject: String? = null,
        board: String? = null,
    ): List<NativeVideoLesson>
}

/**
 * Keeps the Supabase session inside the trusted WebView. Only validated lesson data
 * crosses the bridge; access and refresh tokens never enter Android/Kotlin.
 */
class WebViewStudyVideoLessonsRepository(
    private val requestBridge: (
        action: String,
        payload: JSONObject,
        onResult: (JSONObject) -> Unit,
    ) -> (() -> Unit),
) : StudyVideoLessonsRepository {
    override suspend fun getLessons(): List<NativeVideoLesson> =
        request("get_video_lessons", JSONObject())
            .optJSONArray("lessons")
            .toVideoLessons()

    override suspend fun getProgress(): List<NativeVideoLessonProgress> =
        request("load_video_lesson_progress", JSONObject())
            .optJSONArray("progress")
            .toProgress()

    override suspend fun saveProgress(
        videoId: String,
        watched: Boolean?,
        opened: Boolean,
        lastPositionSeconds: Int?,
    ) {
        requireVideoId(videoId)
        require(lastPositionSeconds == null || lastPositionSeconds in 0..86400)
        val payload =
            JSONObject()
                .put("videoId", videoId)
                .put("opened", opened)
        if (lastPositionSeconds != null) payload.put("lastPositionSeconds", lastPositionSeconds)
        if (watched != null) payload.put("watched", watched)
        val response = request("save_video_lesson_progress", payload)
        if (!response.optBoolean("saved", false)) {
            throw IllegalStateException("O servidor não confirmou o progresso da videoaula.")
        }
    }

    override suspend fun searchLessons(
        query: String,
        subject: String?,
        board: String?,
    ): List<NativeVideoLesson> {
        val normalized = query.trim()
        require(normalized.length in 2..120) { "Informe um assunto com 2 a 120 caracteres." }
        val payload = JSONObject().put("query", normalized)
        subject?.trim()?.takeIf { it.isNotEmpty() }?.let { payload.put("subject", it.take(80)) }
        board?.trim()?.takeIf { it.isNotEmpty() }?.let { payload.put("board", it.take(80)) }
        return request("search_video_lessons", payload)
            .optJSONArray("videos")
            .toVideoLessons()
    }

    private suspend fun request(
        action: String,
        payload: JSONObject,
    ): JSONObject =
        suspendCancellableCoroutine { continuation ->
            val cancel =
                requestBridge(action, payload) { envelope ->
                    if (!envelope.optBoolean("ok", false)) {
                        continuation.resumeWithException(
                            IllegalStateException(
                                envelope.optString("error").ifBlank { "Operação de videoaulas indisponível." },
                            ),
                        )
                    } else {
                        val value = envelope.opt("data")
                        if (value is JSONObject) {
                            continuation.resume(value)
                        } else {
                            continuation.resumeWithException(
                                IllegalStateException("Resposta inválida do catálogo de videoaulas."),
                            )
                        }
                    }
                }
            continuation.invokeOnCancellation { cancel() }
        }

    private fun JSONArray?.toVideoLessons(): List<NativeVideoLesson> {
        val rows = this ?: return emptyList()
        return buildList {
            for (index in 0 until rows.length()) {
                val row = rows.optJSONObject(index) ?: continue
                val videoId = row.optString("videoId").ifBlank { row.optString("video_id") }
                if (!VIDEO_ID.matches(videoId)) continue
                val title = row.optString("title").take(240)
                if (title.isBlank()) continue
                add(
                    NativeVideoLesson(
                        id = row.optString("id").ifBlank { "youtube-$videoId" }.take(160),
                        title = title,
                        subject = row.optString("subject").take(120),
                        topic = row.optString("topic").take(160),
                        channel = row.optString("channel").take(160),
                        videoId = videoId,
                        description = row.optString("description").take(1000),
                    ),
                )
            }
        }
    }

    private fun JSONArray?.toProgress(): List<NativeVideoLessonProgress> {
        val rows = this ?: return emptyList()
        return buildList {
            for (index in 0 until rows.length()) {
                val row = rows.optJSONObject(index) ?: continue
                val videoId = row.optString("videoId").ifBlank { row.optString("video_id") }
                if (!VIDEO_ID.matches(videoId)) continue
                add(
                    NativeVideoLessonProgress(
                        videoId = videoId,
                        watched = row.optBoolean("watched", false),
                        lastOpenedAt = row.optString("lastOpenedAt").takeIf(String::isNotBlank),
                        lastPositionSeconds = row.optInt("lastPositionSeconds", 0).coerceIn(0, 86400),
                    ),
                )
            }
        }
    }

    private fun requireVideoId(videoId: String) {
        require(VIDEO_ID.matches(videoId)) { "Identificador de vídeo inválido." }
    }

    private companion object {
        val VIDEO_ID = Regex("[A-Za-z0-9_-]{11}")
    }
}

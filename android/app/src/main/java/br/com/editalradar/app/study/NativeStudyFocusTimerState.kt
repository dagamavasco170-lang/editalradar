package br.com.editalradar.app.study

import android.content.Context
import java.util.UUID

internal data class NativeStudyFocusTimerState(
    val durationMinutes: Int = 25,
    val remainingSeconds: Int = 25 * 60,
    val isRunning: Boolean = false,
    val deadlineEpochMillis: Long? = null,
    val completedSessions: Int = 0,
    val notice: String? = null,
) {
    val durationSeconds: Int
        get() = durationMinutes * 60

    val remainingFraction: Float
        get() =
            (remainingSeconds.toFloat() / durationSeconds.coerceAtLeast(1))
                .coerceIn(0f, 1f)
}

internal object NativeStudyFocusTimerReducer {
    private val supportedDurations = setOf(25, 50)

    fun initial(completedSessions: Int = 0): NativeStudyFocusTimerState =
        NativeStudyFocusTimerState(
            completedSessions = completedSessions.coerceAtLeast(0),
        )

    fun restore(
        durationMinutes: Int,
        remainingSeconds: Int,
        isRunning: Boolean,
        deadlineEpochMillis: Long?,
        completedSessions: Int,
        nowMillis: Long,
    ): NativeStudyFocusTimerState {
        val safeDuration = durationMinutes.takeIf(supportedDurations::contains) ?: 25
        val durationSeconds = safeDuration * 60
        val state =
            NativeStudyFocusTimerState(
                durationMinutes = safeDuration,
                remainingSeconds = remainingSeconds.coerceIn(0, durationSeconds),
                isRunning = isRunning && deadlineEpochMillis != null && deadlineEpochMillis > 0L,
                deadlineEpochMillis = deadlineEpochMillis?.takeIf { isRunning && it > 0L },
                completedSessions = completedSessions.coerceAtLeast(0),
            )
        return if (state.isRunning) tick(state, nowMillis) else state
    }

    fun chooseDuration(
        state: NativeStudyFocusTimerState,
        minutes: Int,
    ): NativeStudyFocusTimerState {
        require(minutes in supportedDurations) { "Duração de foco inválida." }
        if (state.isRunning) return state
        return state.copy(
            durationMinutes = minutes,
            remainingSeconds = minutes * 60,
            deadlineEpochMillis = null,
            notice = null,
        )
    }

    fun toggle(
        state: NativeStudyFocusTimerState,
        nowMillis: Long,
    ): NativeStudyFocusTimerState {
        if (state.isRunning) {
            val updated = tick(state, nowMillis)
            if (!updated.isRunning) return updated
            return updated.copy(
                isRunning = false,
                deadlineEpochMillis = null,
                notice = null,
            )
        }

        val seconds =
            state.remainingSeconds
                .takeIf { it > 0 }
                ?: state.durationSeconds
        return state.copy(
            remainingSeconds = seconds,
            isRunning = true,
            deadlineEpochMillis = nowMillis + seconds * 1_000L,
            notice = null,
        )
    }

    fun tick(
        state: NativeStudyFocusTimerState,
        nowMillis: Long,
    ): NativeStudyFocusTimerState {
        if (!state.isRunning) return state
        val deadline = state.deadlineEpochMillis ?: return state.copy(isRunning = false)
        val remaining = remainingSeconds(deadline, nowMillis).coerceAtMost(state.durationSeconds)
        if (remaining > 0) return state.copy(remainingSeconds = remaining)

        return state.copy(
            remainingSeconds = 0,
            isRunning = false,
            deadlineEpochMillis = null,
            completedSessions =
                if (state.completedSessions == Int.MAX_VALUE) {
                    Int.MAX_VALUE
                } else {
                    state.completedSessions + 1
                },
            notice = "Sessão concluída! Faça uma pausa e volte com energia.",
        )
    }

    fun reset(state: NativeStudyFocusTimerState): NativeStudyFocusTimerState =
        state.copy(
            remainingSeconds = state.durationSeconds,
            isRunning = false,
            deadlineEpochMillis = null,
            notice = null,
        )

    private fun remainingSeconds(
        deadlineEpochMillis: Long,
        nowMillis: Long,
    ): Int {
        val difference = (deadlineEpochMillis - nowMillis).coerceAtLeast(0L)
        return ((difference + 999L) / 1_000L).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
    }
}

internal fun formatNativeFocusClock(seconds: Int): String {
    val safeSeconds = seconds.coerceAtLeast(0)
    val minutes = safeSeconds / 60
    val remaining = safeSeconds % 60
    return minutes.toString().padStart(2, '0') + ":" + remaining.toString().padStart(2, '0')
}

/**
 * Stores timer state locally per account. Only a stable hash of the user ID is
 * used in preference keys; no Supabase token or profile data is persisted here.
 */
internal class NativeStudyFocusTimerStore(
    context: Context,
) {
    private val preferences =
        context.applicationContext.getSharedPreferences(
            PREFERENCES_NAME,
            Context.MODE_PRIVATE,
        )

    fun load(
        userId: String?,
        nowMillis: Long = System.currentTimeMillis(),
    ): NativeStudyFocusTimerState {
        val prefix = keyPrefix(userId)
        val storedDuration = preferences.getInt("${prefix}_duration", 25)
        val duration = storedDuration.takeIf { it == 25 || it == 50 } ?: 25
        val running = preferences.getBoolean("${prefix}_running", false)
        val deadline =
            preferences.getLong("${prefix}_deadline", 0L).takeIf { it > 0L }
        val remaining =
            preferences.getInt("${prefix}_remaining", duration * 60)
        val sessions = preferences.getInt("${prefix}_sessions", 0)
        val restored =
            NativeStudyFocusTimerReducer.restore(
                durationMinutes = duration,
                remainingSeconds = remaining,
                isRunning = running,
                deadlineEpochMillis = deadline,
                completedSessions = sessions,
                nowMillis = nowMillis,
            )
        // Persist an elapsed session immediately so reopening the app cannot count
        // the same completed deadline again if the process is killed right away.
        save(userId, restored)
        return restored
    }

    fun save(
        userId: String?,
        state: NativeStudyFocusTimerState,
    ) {
        val prefix = keyPrefix(userId)
        preferences
            .edit()
            .putInt("${prefix}_duration", state.durationMinutes)
            .putInt("${prefix}_remaining", state.remainingSeconds)
            .putBoolean("${prefix}_running", state.isRunning)
            .putLong("${prefix}_deadline", state.deadlineEpochMillis ?: 0L)
            .putInt("${prefix}_sessions", state.completedSessions)
            .apply()
    }

    private fun keyPrefix(userId: String?): String {
        val normalized =
            userId?.trim()?.takeIf { it.isNotEmpty() && it.length <= 128 }
                ?: "visitor"
        val key = UUID.nameUUIDFromBytes(normalized.toByteArray(Charsets.UTF_8))
        return "focus_$key"
    }

    private companion object {
        const val PREFERENCES_NAME = "editalradar_native_focus"
    }
}

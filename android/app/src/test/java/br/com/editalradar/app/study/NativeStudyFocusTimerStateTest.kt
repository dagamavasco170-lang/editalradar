package br.com.editalradar.app.study

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class NativeStudyFocusTimerStateTest {
    @Test
    fun startsWithTwentyFiveMinuteFocusSession() {
        val state = NativeStudyFocusTimerReducer.initial()

        assertEquals(25, state.durationMinutes)
        assertEquals(1_500, state.remainingSeconds)
        assertEquals(1f, state.remainingFraction)
        assertFalse(state.isRunning)
        assertEquals(0, state.completedSessions)
    }

    @Test
    fun switchesBetweenSupportedPresetsOnlyWhenPaused() {
        val initial = NativeStudyFocusTimerReducer.initial()
        val deepFocus = NativeStudyFocusTimerReducer.chooseDuration(initial, 50)

        assertEquals(50, deepFocus.durationMinutes)
        assertEquals(3_000, deepFocus.remainingSeconds)
        val running = NativeStudyFocusTimerReducer.toggle(deepFocus, 10_000L)
        val selectionWhileRunning =
            NativeStudyFocusTimerReducer.chooseDuration(running, 25)

        assertTrue(selectionWhileRunning.isRunning)
        assertEquals(50, selectionWhileRunning.durationMinutes)
        assertEquals(running.deadlineEpochMillis, selectionWhileRunning.deadlineEpochMillis)
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsUnsupportedDuration() {
        NativeStudyFocusTimerReducer.chooseDuration(
            NativeStudyFocusTimerReducer.initial(),
            30,
        )
    }

    @Test
    fun pauseAndResumeUseAbsoluteDeadlineInsteadOfTickCounts() {
        val started =
            NativeStudyFocusTimerReducer.toggle(
                NativeStudyFocusTimerReducer.initial(),
                100_000L,
            )
        assertEquals(1_600_000L, started.deadlineEpochMillis)

        val paused = NativeStudyFocusTimerReducer.toggle(started, 125_250L)
        assertFalse(paused.isRunning)
        assertNull(paused.deadlineEpochMillis)
        assertEquals(1_475, paused.remainingSeconds)

        val resumed = NativeStudyFocusTimerReducer.toggle(paused, 200_000L)
        assertTrue(resumed.isRunning)
        assertEquals(1_675_000L, resumed.deadlineEpochMillis)
    }

    @Test
    fun completingSessionIncrementsCounterExactlyOnce() {
        val started =
            NativeStudyFocusTimerReducer.toggle(
                NativeStudyFocusTimerReducer.initial(completedSessions = 4),
                0L,
            )
        val completed = NativeStudyFocusTimerReducer.tick(started, 1_500_000L)
        val repeatedTick = NativeStudyFocusTimerReducer.tick(completed, 1_600_000L)

        assertFalse(completed.isRunning)
        assertEquals(0, completed.remainingSeconds)
        assertEquals(5, completed.completedSessions)
        assertEquals(
            "Sessão concluída! Faça uma pausa e volte com energia.",
            completed.notice,
        )
        assertSame(completed, repeatedTick)
    }

    @Test
    fun expiredSessionIsCountedWhenRestoredAfterAppWasClosed() {
        val restored =
            NativeStudyFocusTimerReducer.restore(
                durationMinutes = 25,
                remainingSeconds = 1,
                isRunning = true,
                deadlineEpochMillis = 20_000L,
                completedSessions = 2,
                nowMillis = 20_001L,
            )

        assertFalse(restored.isRunning)
        assertEquals(3, restored.completedSessions)
        assertEquals(0, restored.remainingSeconds)
    }

    @Test
    fun activeSessionRestoresRemainingTimeAfterAppWasClosed() {
        val restored =
            NativeStudyFocusTimerReducer.restore(
                durationMinutes = 50,
                remainingSeconds = 2_500,
                isRunning = true,
                deadlineEpochMillis = 90_000L,
                completedSessions = 7,
                nowMillis = 65_000L,
            )

        assertTrue(restored.isRunning)
        assertEquals(25, restored.remainingSeconds)
        assertEquals(7, restored.completedSessions)
    }

    @Test
    fun restoresNeverExtendsSessionBeyondItsSelectedDurationAfterClockRollback() {
        val restored =
            NativeStudyFocusTimerReducer.restore(
                durationMinutes = 25,
                remainingSeconds = 900,
                isRunning = true,
                deadlineEpochMillis = 3_000_000L,
                completedSessions = 0,
                nowMillis = 0L,
            )

        assertEquals(1_500, restored.remainingSeconds)
    }

    @Test
    fun resetsWithoutChangingCompletedSessionCount() {
        val running =
            NativeStudyFocusTimerReducer.toggle(
                NativeStudyFocusTimerReducer.initial(completedSessions = 3),
                0L,
            )
        val reset = NativeStudyFocusTimerReducer.reset(running)

        assertFalse(reset.isRunning)
        assertNull(reset.deadlineEpochMillis)
        assertEquals(1_500, reset.remainingSeconds)
        assertEquals(3, reset.completedSessions)
        assertNull(reset.notice)
    }

    @Test
    fun finishedTimerStartsAnotherFullCycleOnNextStart() {
        val finished =
            NativeStudyFocusTimerReducer.tick(
                NativeStudyFocusTimerReducer.toggle(
                    NativeStudyFocusTimerReducer.initial(),
                    0L,
                ),
                1_500_000L,
            )
        val startedAgain = NativeStudyFocusTimerReducer.toggle(finished, 2_000_000L)

        assertTrue(startedAgain.isRunning)
        assertEquals(1_500, startedAgain.remainingSeconds)
        assertEquals(3_500_000L, startedAgain.deadlineEpochMillis)
        assertEquals(1, startedAgain.completedSessions)
    }

    @Test
    fun completedSessionCountNeverOverflows() {
        val started =
            NativeStudyFocusTimerReducer.toggle(
                NativeStudyFocusTimerReducer.initial(
                    completedSessions = Int.MAX_VALUE,
                ),
                0L,
            )
        val completed = NativeStudyFocusTimerReducer.tick(started, 1_500_000L)

        assertEquals(Int.MAX_VALUE, completed.completedSessions)
    }
}

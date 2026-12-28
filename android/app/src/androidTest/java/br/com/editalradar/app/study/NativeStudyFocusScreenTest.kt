package br.com.editalradar.app.study

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class NativeStudyFocusScreenTest {
    @get:Rule
    val composeRule = createComposeRule()

    @Test
    fun rendersNativeFocusControlsAndAccessibleTimer() {
        composeRule.setContent {
            NativeStudyFocusScreen(
                userId = "focus-screen-test",
                onBack = {},
            )
        }

        composeRule.onNodeWithText("Hora de focar em você.").assertIsDisplayed()
        composeRule.onNodeWithText("25 min · foco").assertIsDisplayed()
        composeRule.onNodeWithText("50 min · profundo").assertIsDisplayed()
        composeRule.onNodeWithContentDescription("Tempo restante 25:00").assertIsDisplayed()
        composeRule.onNodeWithText("Iniciar foco").assertIsDisplayed()
        composeRule.onNodeWithText("Reiniciar").assertIsDisplayed()
        composeRule.onNodeWithText("Sessões de foco concluídas").performScrollTo()
        composeRule.onNodeWithText("0").assertIsDisplayed()
    }

    @Test
    fun selectsDeepFocusAndAllowsPauseResumeAndReset() {
        composeRule.setContent {
            NativeStudyFocusScreen(
                userId = "focus-screen-controls-test",
                onBack = {},
            )
        }

        composeRule.onNodeWithText("50 min · profundo").performClick()
        composeRule.onNodeWithContentDescription("Tempo restante 50:00").assertIsDisplayed()
        composeRule.onNodeWithText("Iniciar foco").performClick()
        composeRule.onNodeWithText("Pausar sessão").assertIsDisplayed()

        composeRule.onNodeWithText("25 min · foco").assertIsDisplayed()
        composeRule.onNodeWithText("50 min · profundo").assertIsDisplayed()
        composeRule.onNodeWithText("Pausar sessão").performClick()
        composeRule.onNodeWithText("Iniciar foco").assertIsDisplayed()
        composeRule.onNodeWithText("Reiniciar").performClick()
        composeRule.onNodeWithContentDescription("Tempo restante 50:00").assertIsDisplayed()
    }

    @Test
    fun restoresSessionCountSeparatelyForEachAccount() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val store = NativeStudyFocusTimerStore(context)
        store.save("focus-account-a", NativeStudyFocusTimerReducer.initial(completedSessions = 8))
        store.save("focus-account-b", NativeStudyFocusTimerReducer.initial(completedSessions = 2))

        assertEquals(8, store.load("focus-account-a").completedSessions)
        assertEquals(2, store.load("focus-account-b").completedSessions)
        assertEquals(0, store.load("focus-account-c").completedSessions)
    }

    @Test
    fun backActionReturnsToStudyArea() {
        var returned = false
        composeRule.setContent {
            NativeStudyFocusScreen(
                userId = "focus-back-test",
                onBack = { returned = true },
            )
        }

        composeRule.onNodeWithText("Voltar").performClick()
        composeRule.runOnIdle {
            assertEquals(true, returned)
        }
    }

    @Test
    fun persistsAndRestoresAnActiveSessionFromItsAbsoluteDeadline() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val store = NativeStudyFocusTimerStore(context)
        val started =
            NativeStudyFocusTimerReducer.toggle(
                NativeStudyFocusTimerReducer.initial(),
                nowMillis = 100_000L,
            )
        store.save("focus-session-restore-test", started)

        val restored =
            store.load(
                "focus-session-restore-test",
                nowMillis = 110_000L,
            )

        assertEquals(true, restored.isRunning)
        assertEquals(1_490, restored.remainingSeconds)
        assertEquals(1_600_000L, restored.deadlineEpochMillis)
    }
}

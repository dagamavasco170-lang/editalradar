package br.com.editalradar.app.study

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class NativeStudyQuestionRouteTest {
    @get:Rule
    val composeRule = createComposeRule()

    @Test
    fun loadingThenQuestionCanBeAnswered() {
        val gate = CompletableDeferred<StudyQuestion?>()
        val repository = FakeStudyQuestionRepository(questionResult = { gate.await() })

        composeRule.setContent {
            NativeStudyQuestionRoute(
                questionId = 42L,
                repository = repository,
                onBack = {},
            )
        }

        composeRule.onNodeWithText("Carregando questão oficial…").assertIsDisplayed()
        composeRule.runOnIdle { gate.complete(sampleQuestion()) }

        composeRule.onNodeWithText("Enunciado oficial  sem normalizar.").assertIsDisplayed()
        composeRule.onNode(hasScrollAction()).performScrollToNode(hasText("a. Alternativa A"))
        composeRule.onNodeWithText("a. Alternativa A").performClick()
        composeRule.onNodeWithText("Responder").performClick()

        composeRule.waitUntil(5_000) {
            composeRule.onAllNodesWithText("Resposta correta").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithText("Explicação do servidor.").assertIsDisplayed()
        assertEquals("a", repository.checkedOptionId)
    }

    @Test
    fun expiredSessionCanRecoverAndAnswerAfterRetry() {
        var loadAttempts = 0
        val repository =
            FakeStudyQuestionRepository(
                questionResult = {
                    loadAttempts += 1
                    if (loadAttempts == 1) {
                        throw IllegalStateException("Sessão expirada.")
                    }
                    sampleQuestion()
                },
            )

        composeRule.setContent {
            NativeStudyQuestionRoute(
                questionId = 42L,
                repository = repository,
                onBack = {},
            )
        }

        composeRule.onNodeWithText("Sessão expirada.").assertIsDisplayed()
        composeRule.onNodeWithText("Tentar novamente").performClick()

        composeRule.onNodeWithText("Enunciado oficial  sem normalizar.").assertIsDisplayed()
        composeRule.onNodeWithText("a. Alternativa A").performClick()
        composeRule.onNodeWithText("Responder").performClick()

        composeRule.waitUntil(5_000) {
            composeRule.onAllNodesWithText("Resposta correta").fetchSemanticsNodes().isNotEmpty()
        }
        assertEquals(2, repository.questionCalls)
        assertEquals("a", repository.checkedOptionId)
    }

    @Test
    fun missingServerAttemptCanBeRegeneratedAndUsed() {
        val repository =
            FakeStudyQuestionRepository(
                attemptsResult = { calls ->
                    if (calls == 1) {
                        emptyList()
                    } else {
                        listOf(StudyAnswerAttempt(42L, "server-attempt"))
                    }
                },
            )

        composeRule.setContent {
            NativeStudyQuestionRoute(
                questionId = 42L,
                repository = repository,
                onBack = {},
            )
        }

        composeRule
            .onNodeWithText(
                "Não foi possível iniciar uma tentativa autenticada para esta questão.",
            ).assertIsDisplayed()
        composeRule.onNodeWithText("Gerar nova tentativa").performClick()

        composeRule.onNodeWithText("Enunciado oficial  sem normalizar.").assertIsDisplayed()
        composeRule.onNodeWithText("a. Alternativa A").performClick()
        composeRule.onNodeWithText("Responder").performClick()

        composeRule.waitUntil(5_000) {
            composeRule.onAllNodesWithText("Resposta correta").fetchSemanticsNodes().isNotEmpty()
        }
        assertEquals("a", repository.checkedOptionId)
    }

    @Test
    fun backActionReturnsToPreviousScreen() {
        var backCalled = false
        composeRule.setContent {
            NativeStudyQuestionRoute(
                questionId = 42L,
                repository = FakeStudyQuestionRepository(),
                onBack = { backCalled = true },
            )
        }

        composeRule.onNodeWithText("Voltar").performClick()
        composeRule.runOnIdle { assertEquals(true, backCalled) }
    }

    private class FakeStudyQuestionRepository(
        private val questionResult: suspend () -> StudyQuestion? = { sampleQuestion() },
        private val attemptsResult: (Int) -> List<StudyAnswerAttempt> = {
            listOf(StudyAnswerAttempt(42L, "server-attempt"))
        },
    ) : StudyQuestionRepository {
        var questionCalls = 0
        private var attemptCalls = 0
        var checkedOptionId: String? = null

        override suspend fun getQuestion(questionId: Long): StudyQuestion? {
            questionCalls += 1
            return questionResult()
        }

        override suspend fun beginAnswerAttempts(questionIds: List<Long>): List<StudyAnswerAttempt> {
            attemptCalls += 1
            return attemptsResult(attemptCalls)
        }

        override suspend fun checkAnswer(
            questionId: Long,
            selectedOptionId: String,
            attemptId: String,
        ): StudyAnswerCheckResult {
            checkedOptionId = selectedOptionId
            return StudyAnswerCheckResult(
                correct = true,
                explanation = "Explicação do servidor.",
                replayed = false,
            )
        }
    }
}

private fun sampleQuestion() =
    StudyQuestion(
        id = 42L,
        statement = "Enunciado oficial  sem normalizar.",
        options =
            listOf(
                StudyQuestionOption(id = "a", text = "Alternativa A"),
                StudyQuestionOption(id = "b", text = "Alternativa B"),
            ),
        subject = "Direito",
        examName = "Prova objetiva",
        institution = "Banca",
        year = 2026,
        origin = "PDF oficial",
        reviewStatus = "approved",
        source =
            OfficialQuestionSource(
                sourceUrl = "https://example.org/prova.pdf",
                rightsHolder = "Instituição responsável",
                licenseStatus = "authorized",
                licenseProofUrl = null,
                rightsBasis = null,
                documentSha256 = null,
                pageNumber = 2,
                questionNumber = 4,
                fingerprint = null,
                originalPageImagePath = null,
            ),
    )

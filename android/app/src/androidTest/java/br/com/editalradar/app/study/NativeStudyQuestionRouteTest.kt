package br.com.editalradar.app.study

import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.atomic.AtomicBoolean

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
        composeRule.runOnIdle {
            gate.complete(sampleQuestion(originalPageImageUrl = "https://example.org/signed-page.jpg"))
        }

        composeRule.onNodeWithText("Enunciado oficial  sem normalizar.").assertIsDisplayed()
        composeRule.onNodeWithContentDescription("Página original da prova").assertExists()
        composeRule.onNode(hasScrollAction()).performScrollToNode(hasText("a. Alternativa A"))
        composeRule.onNodeWithText("a. Alternativa A").performClick()
        composeRule.onNodeWithText("Responder").performClick()

        composeRule.waitUntil(5_000) {
            composeRule.onAllNodesWithText("Resposta correta").fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithText("Explicação do servidor.").assertIsDisplayed()
        assertEquals("a", repository.checkedOptionId)
        assertEquals(42L, repository.recordedQuestionId)
        assertEquals("a", repository.recordedOptionId)
        assertEquals(true, repository.recordedCorrect)
        assertEquals("exam_import", repository.recordedOrigin)
        assertEquals("server-attempt", repository.recordedAttemptId)
    }

    @Test
    fun failedProgressWriteCanRetryWithoutCheckingAnswerAgain() {
        val repository =
            FakeStudyQuestionRepository(
                progressResult = { calls ->
                    if (calls == 1) {
                        throw IllegalStateException("Falha temporária ao salvar histórico.")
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

        composeRule.onNodeWithText("Enunciado oficial  sem normalizar.").assertIsDisplayed()
        composeRule.onNodeWithText("a. Alternativa A").performClick()
        composeRule.onNodeWithText("Responder").performClick()
        composeRule.onNodeWithText("Resposta correta").assertIsDisplayed()
        composeRule.onNodeWithText("Falha temporária ao salvar histórico.").assertIsDisplayed()

        composeRule.onNodeWithText("Tentar salvar no histórico").performClick()
        composeRule.waitUntil(5_000) {
            composeRule.onAllNodesWithText("Tentar salvar no histórico").fetchSemanticsNodes().isEmpty()
        }

        assertEquals(1, repository.checkCalls)
        assertEquals(2, repository.progressCalls)
        assertEquals(listOf("server-attempt"), repository.checkedAttemptIds)
        assertEquals("server-attempt", repository.recordedAttemptId)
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
    fun timedOutAnswerCanRetryWithTheSameServerAttempt() {
        val repository =
            FakeStudyQuestionRepository(
                checkResult = { calls ->
                    if (calls == 1) {
                        throw IllegalStateException("Tempo limite excedido.")
                    }
                    StudyAnswerCheckResult(
                        correct = true,
                        explanation = "Explicação do servidor.",
                        replayed = true,
                    )
                },
            )

        composeRule.setContent {
            NativeStudyQuestionRoute(
                questionId = 42L,
                repository = repository,
                onBack = {},
            )
        }

        composeRule.onNodeWithText("Enunciado oficial  sem normalizar.").assertIsDisplayed()
        composeRule.onNodeWithText("a. Alternativa A").performClick()
        composeRule.onNodeWithText("Responder").performClick()
        composeRule.onNodeWithText("Tempo limite excedido.").assertIsDisplayed()

        composeRule.onNodeWithText("Responder").performClick()
        composeRule.waitUntil(5_000) {
            composeRule.onAllNodesWithText("Resposta correta").fetchSemanticsNodes().isNotEmpty()
        }

        assertEquals(2, repository.checkCalls)
        assertEquals(listOf("server-attempt", "server-attempt"), repository.checkedAttemptIds)
    }

    @Test
    fun backActionDisposesNativeRouteAndCancelsPendingLoad() {
        val loadCancelled = AtomicBoolean(false)
        val visible = mutableStateOf(true)
        val repository =
            FakeStudyQuestionRepository(
                questionResult = {
                    suspendCancellableCoroutine { continuation ->
                        continuation.invokeOnCancellation { loadCancelled.set(true) }
                    }
                },
            )

        composeRule.setContent {
            if (visible.value) {
                NativeStudyQuestionRoute(
                    questionId = 42L,
                    repository = repository,
                    onBack = { visible.value = false },
                )
            }
        }

        composeRule.onNodeWithText("Voltar").performClick()
        composeRule.waitUntil(5_000) { loadCancelled.get() }
        composeRule.runOnIdle { assertEquals(false, visible.value) }
    }

    @Test
    fun cancellingRepositoryRequestCancelsBridgeRequest() =
        runBlocking {
            val bridgeCancelled = AtomicBoolean(false)
            val repository =
                WebViewStudyQuestionRepository { _, _, _ ->
                    { bridgeCancelled.set(true) }
                }

            val request = launch { repository.getQuestion(42L) }
            yield()
            request.cancelAndJoin()

            assertTrue(bridgeCancelled.get())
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
        private val checkResult: (Int) -> StudyAnswerCheckResult = {
            StudyAnswerCheckResult(
                correct = true,
                explanation = "Explicação do servidor.",
                replayed = false,
            )
        },
        private val progressResult: (Int) -> Unit = {},
    ) : StudyQuestionRepository {
        var questionCalls = 0
        private var attemptCalls = 0
        var checkedOptionId: String? = null
        var checkCalls = 0
        val checkedAttemptIds = mutableListOf<String>()
        var recordedQuestionId: Long? = null
        var recordedOptionId: String? = null
        var recordedCorrect: Boolean? = null
        var recordedOrigin: String? = null
        var recordedAttemptId: String? = null
        var progressCalls = 0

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
            checkedAttemptIds += attemptId
            checkCalls += 1
            return checkResult(checkCalls)
        }

        override suspend fun recordAnswerProgress(
            questionId: Long,
            selectedOptionId: String,
            correct: Boolean,
            origin: String,
            attemptId: String,
        ) {
            progressCalls += 1
            progressResult(progressCalls)
            recordedQuestionId = questionId
            recordedOptionId = selectedOptionId
            recordedCorrect = correct
            recordedOrigin = origin
            recordedAttemptId = attemptId
        }
    }
}

private fun sampleQuestion(originalPageImageUrl: String? = null) =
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
        origin = "exam_import",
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
                originalPageImageUrl = originalPageImageUrl,
            ),
    )

package br.com.editalradar.app.study

import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONArray
import org.json.JSONObject
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * Authenticated repository adapter that delegates all Supabase work to the existing
 * WebView client. No access/refresh token or service-role credential enters Kotlin.
 */
class WebViewStudyQuestionRepository(
    private val requestBridge: (
        action: String,
        payload: JSONObject,
        onResult: (JSONObject) -> Unit,
    ) -> (() -> Unit),
) : StudyQuestionRepository {
    override suspend fun getQuestion(questionId: Long): StudyQuestion? {
        require(questionId > 0) { "Identificador de questão inválido." }
        val response =
            request(
                "get_question",
                JSONObject().put("questionId", questionId),
            ) ?: return null
        return response.toStudyQuestion()
    }

    override suspend fun beginAnswerAttempts(questionIds: List<Long>): List<StudyAnswerAttempt> {
        require(questionIds.isNotEmpty() && questionIds.size <= 80) {
            "A solicitação deve conter entre 1 e 80 questões."
        }
        require(questionIds.all { it > 0 }) { "Identificador de questão inválido." }
        val payload = JSONObject().put("questionIds", JSONArray(questionIds.distinct()))
        val response =
            request("begin_answer_attempts", payload)
                ?: throw IllegalStateException("O servidor não retornou as tentativas.")
        val attempts = response.optJSONArray("attempts") ?: JSONArray()
        return buildList {
            for (index in 0 until attempts.length()) {
                val item = attempts.optJSONObject(index) ?: continue
                val questionId = item.optLong("questionId", -1L)
                val attemptId = item.optString("attemptId")
                if (questionId > 0 && attemptId.isNotBlank()) {
                    add(StudyAnswerAttempt(questionId = questionId, attemptId = attemptId))
                }
            }
        }
    }

    override suspend fun checkAnswer(
        questionId: Long,
        selectedOptionId: String,
        attemptId: String,
    ): StudyAnswerCheckResult {
        require(questionId > 0) { "Identificador de questão inválido." }
        require(selectedOptionId.isNotBlank() && selectedOptionId.length <= 64) {
            "Alternativa selecionada inválida."
        }
        require(attemptId.isNotBlank() && attemptId.length <= 64) {
            "Tentativa emitida pelo servidor inválida."
        }
        val response =
            request(
                "check_answer",
                JSONObject()
                    .put("questionId", questionId)
                    .put("selectedOptionId", selectedOptionId)
                    .put("attemptId", attemptId),
            ) ?: throw IllegalStateException("O servidor não retornou a correção.")
        if (!response.has("correct")) {
            throw IllegalStateException("Resposta de correção inválida.")
        }
        return StudyAnswerCheckResult(
            correct = response.getBoolean("correct"),
            explanation = response.optString("explanation"),
            replayed = response.optBoolean("replayed", false),
        )
    }

    override suspend fun recordAnswerProgress(
        questionId: Long,
        selectedOptionId: String,
        correct: Boolean,
        origin: String,
        attemptId: String,
    ) {
        require(questionId > 0) { "Identificador de questão inválido." }
        require(selectedOptionId.isNotBlank() && selectedOptionId.length <= 64) {
            "Alternativa selecionada inválida."
        }
        require(attemptId.isNotBlank() && attemptId.length <= 64) {
            "Tentativa emitida pelo servidor inválida."
        }
        require(origin in setOf("exam_import", "ai_generated", "licensed")) {
            "Origem da questão inválida."
        }
        val response =
            request(
                "record_answer_progress",
                JSONObject()
                    .put("questionId", questionId)
                    .put("selectedOptionId", selectedOptionId)
                    .put("correct", correct)
                    .put("origin", origin)
                    .put("attemptId", attemptId),
            ) ?: throw IllegalStateException("O histórico não confirmou o registro.")
        if (!response.optBoolean("accepted", false)) {
            throw IllegalStateException("O histórico não confirmou o registro.")
        }
    }

    private suspend fun request(
        action: String,
        payload: JSONObject,
    ): JSONObject? =
        suspendCancellableCoroutine { continuation ->
            val cancelRequest =
                requestBridge(action, payload) { envelope ->
                    if (!envelope.optBoolean("ok", false)) {
                        continuation.resumeWithException(
                            IllegalStateException(
                                envelope.optString("error").ifBlank {
                                    "Operação de estudo indisponível."
                                },
                            ),
                        )
                    } else {
                        val value = envelope.opt("data")
                        if (value == null || value == JSONObject.NULL) {
                            continuation.resume(null)
                        } else if (value is JSONObject) {
                            continuation.resume(value)
                        } else {
                            continuation.resumeWithException(
                                IllegalStateException("Formato de resposta de estudo inválido."),
                            )
                        }
                    }
                }
            continuation.invokeOnCancellation { cancelRequest() }
        }

    private fun JSONObject.toStudyQuestion(): StudyQuestion {
        val optionRows =
            optJSONArray("options")
                ?: throw IllegalStateException("Alternativas da questão indisponíveis.")
        val options =
            buildList {
                for (index in 0 until optionRows.length()) {
                    val option =
                        optionRows.optJSONObject(index)
                            ?: throw IllegalStateException("Alternativa oficial inválida.")
                    add(
                        StudyQuestionOption(
                            id = option.getString("id"),
                            text = option.getString("text"),
                        ),
                    )
                }
            }
        if (options.size < 2) {
            throw IllegalStateException("A questão não possui alternativas suficientes.")
        }

        return StudyQuestion(
            id = getLong("id"),
            statement = getString("prompt"),
            options = options,
            subject = getString("discipline"),
            examName = getString("exam_name"),
            institution = getString("board"),
            year = getInt("exam_year"),
            origin = getString("origin"),
            reviewStatus = getString("review_status"),
            source =
                OfficialQuestionSource(
                    sourceUrl = getString("source_url"),
                    rightsHolder = getString("rights_holder"),
                    licenseStatus = getString("license_status"),
                    licenseProofUrl = nullableString("license_proof_url"),
                    rightsBasis = nullableString("rights_basis"),
                    documentSha256 = nullableString("source_document_sha256"),
                    pageNumber = nullableInt("source_page"),
                    questionNumber = nullableInt("source_question_number"),
                    fingerprint = nullableString("source_fingerprint"),
                    originalPageImagePath = nullableString("source_page_image_path"),
                    originalPageImageUrl = nullableString("source_page_image_url"),
                ),
        )
    }

    private fun JSONObject.nullableString(name: String): String? = if (isNull(name)) null else optString(name)

    private fun JSONObject.nullableInt(name: String): Int? = if (isNull(name) || !has(name)) null else optInt(name)
}

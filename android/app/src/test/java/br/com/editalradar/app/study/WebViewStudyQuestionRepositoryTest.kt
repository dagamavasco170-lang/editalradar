package br.com.editalradar.app.study

import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class WebViewStudyQuestionRepositoryTest {
    @Test
    fun preservesOfficialPromptOptionsAndProvenanceWithoutNormalization() =
        runBlocking {
            val prompt = "  Enunciado oficial  com espaços.\nLinha seguinte — ação, exceção e pontuação!  "
            val firstOption = "  Primeira alternativa; texto literal.  "
            val secondOption = "Segunda alternativa\ncom quebra preservada."
    
            var requestedAction: String? = null
            var requestedQuestionId: Long? = null
            val repository =
                WebViewStudyQuestionRepository { action, payload, onResult ->
                    requestedAction = action
                    requestedQuestionId = payload.getLong("questionId")
                    onResult(
                        JSONObject()
                            .put("ok", true)
                            .put("data", questionPayload(prompt, firstOption, secondOption)),
                    )
                    val noOpCancellation: () -> Unit = {}
                    noOpCancellation
                }
    
            val question = repository.getQuestion(42L)
    
            assertEquals("get_question", requestedAction)
            assertEquals(42L, requestedQuestionId)
            assertEquals(prompt, question?.statement)
            assertEquals(listOf("A", "B"), question?.options?.map { it.id })
            assertEquals(listOf(firstOption, secondOption), question?.options?.map { it.text })
            assertEquals("exam_import", question?.origin)
            assertEquals("https://orgao.gov.br/provas/caderno.pdf", question?.source?.sourceUrl)
            assertEquals(7, question?.source?.pageNumber)
            assertEquals(18, question?.source?.questionNumber)
            assertEquals("source-fingerprint-18", question?.source?.fingerprint)
            assertNull(question?.source?.originalPageImageUrl)
        }

    @Test
    fun rejectsQuestionWithFewerThanTwoAlternatives() {
        val repository =
            repositoryReturning(
                questionPayload(
                    prompt = "Enunciado",
                    firstOption = "Única alternativa",
                    secondOption = null,
                ),
            )

        val error =
            assertThrows(IllegalStateException::class.java) {
                runBlocking { repository.getQuestion(42L) }
            }

        assertEquals("A questão não possui alternativas suficientes.", error.message)
    }

    @Test
    fun rejectsAlternativeWithoutOfficialTextInsteadOfInventingContent() {
        val payload =
            questionPayload("Enunciado", "Alternativa A", "Alternativa B")
                .put(
                    "options",
                    JSONArray()
                        .put(JSONObject().put("id", "A").put("text", "Alternativa A"))
                        .put(JSONObject().put("id", "B")),
                )
        val repository = repositoryReturning(payload)

        assertThrows(Exception::class.java) {
            runBlocking { repository.getQuestion(42L) }
        }
    }

    private fun repositoryReturning(question: JSONObject) =
        WebViewStudyQuestionRepository { _, _, onResult ->
            onResult(JSONObject().put("ok", true).put("data", question))
            val noOpCancellation: () -> Unit = {}
            noOpCancellation
        }

    private fun questionPayload(
        prompt: String,
        firstOption: String,
        secondOption: String?,
    ): JSONObject {
        val options =
            JSONArray()
                .put(JSONObject().put("id", "A").put("text", firstOption))
        if (secondOption != null) {
            options.put(JSONObject().put("id", "B").put("text", secondOption))
        }

        return JSONObject()
            .put("id", 42L)
            .put("prompt", prompt)
            .put("options", options)
            .put("discipline", "Direito Administrativo")
            .put("exam_name", "Concurso de exemplo")
            .put("board", "Banca oficial")
            .put("exam_year", 2025)
            .put("origin", "exam_import")
            .put("review_status", "approved")
            .put("source_url", "https://orgao.gov.br/provas/caderno.pdf")
            .put("rights_holder", "Órgão responsável")
            .put("license_status", "authorized")
            .put("license_proof_url", JSONObject.NULL)
            .put("rights_basis", JSONObject.NULL)
            .put("source_document_sha256", "document-sha256")
            .put("source_page", 7)
            .put("source_question_number", 18)
            .put("source_fingerprint", "source-fingerprint-18")
            .put("source_page_image_path", JSONObject.NULL)
            .put("source_page_image_url", JSONObject.NULL)
    }
}

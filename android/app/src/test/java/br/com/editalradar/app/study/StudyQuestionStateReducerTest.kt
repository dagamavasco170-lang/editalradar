package br.com.editalradar.app.study

import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class StudyQuestionStateReducerTest {
    private val question =
        StudyQuestion(
            id = 42L,
            statement = "Enunciado oficial  sem normalizar.",
            options =
                listOf(
                    StudyQuestionOption(id = "A", text = "Primeira alternativa"),
                    StudyQuestionOption(id = "B", text = "Segunda alternativa"),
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
                    originalPageImageUrl = null,
                ),
        )

    @Test
    fun loadingAndEmptyStatesAreExplicit() {
        assertSame(StudyQuestionUiState.Loading, StudyQuestionStateReducer.loading())
        assertSame(StudyQuestionUiState.Empty, StudyQuestionStateReducer.loaded(null))
    }

    @Test
    fun failurePreservesTheProvidedMessage() {
        assertEquals(
            StudyQuestionUiState.Error("Sessão expirada."),
            StudyQuestionStateReducer.failed("Sessão expirada."),
        )
    }

    @Test
    fun loadedQuestionStartsWithoutASelection() {
        assertEquals(
            StudyQuestionUiState.Content(question = question),
            StudyQuestionStateReducer.loaded(question),
        )
    }

    @Test
    fun validOptionCanBeSelected() {
        val initial = StudyQuestionStateReducer.loaded(question)
        val selected = StudyQuestionStateReducer.select(initial, "B")

        assertEquals(
            StudyQuestionUiState.Content(question = question, selectedOptionId = "B"),
            selected,
        )
    }

    @Test
    fun unknownOptionIsRejectedWithoutChangingState() {
        val initial = StudyQuestionStateReducer.loaded(question)
        assertSame(initial, StudyQuestionStateReducer.select(initial, "Z"))
    }

    @Test
    fun disabledSubmissionCannotChangeSelection() {
        val disabled =
            StudyQuestionUiState.Content(
                question = question,
                selectedOptionId = "A",
                submissionEnabled = false,
            )

        assertSame(disabled, StudyQuestionStateReducer.select(disabled, "B"))
    }

    @Test
    fun nonContentStatesCannotAcceptSelection() {
        assertTrue(
            StudyQuestionStateReducer.select(
                StudyQuestionUiState.Error("Falha"),
                "A",
            ) is StudyQuestionUiState.Error,
        )
    }
}

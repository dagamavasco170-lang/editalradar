package br.com.editalradar.app.study

/**
 * Immutable representation of a question already stored in the existing study bank.
 *
 * Official text is opaque content: consumers must render it verbatim and must not
 * trim, normalize whitespace, paraphrase, or reconstruct it from generated text.
 */
data class StudyQuestion(
    val id: String,
    val statement: String,
    val options: List<StudyQuestionOption>,
    val subject: String?,
    val examName: String?,
    val institution: String?,
    val year: Int?,
    val source: OfficialQuestionSource,
)

data class StudyQuestionOption(
    val id: String,
    val label: String,
    val text: String,
)

data class OfficialQuestionSource(
    val sourceId: String,
    val documentTitle: String,
    val pageNumber: Int?,
    val originalPageImageUrl: String?,
    val transcriptionVerified: Boolean,
)

/** Answer key is deliberately separate from the question payload shown before submission. */
data class OfficialAnswerKey(
    val questionId: String,
    val correctOptionId: String?,
    val explanation: String?,
    val annulled: Boolean,
)

data class StudyAnswerSubmission(
    val questionId: String,
    val selectedOptionId: String,
    val answeredAtEpochMillis: Long,
)

sealed interface StudyQuestionUiState {
    data object Loading : StudyQuestionUiState

    data object Empty : StudyQuestionUiState

    data class Content(
        val question: StudyQuestion,
        val selectedOptionId: String? = null,
        val submissionEnabled: Boolean = true,
    ) : StudyQuestionUiState

    data class Error(
        val message: String,
    ) : StudyQuestionUiState
}

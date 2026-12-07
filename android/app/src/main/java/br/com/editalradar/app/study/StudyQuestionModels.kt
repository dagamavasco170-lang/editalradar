package br.com.editalradar.app.study

/**
 * Immutable projection of public.study_questions.
 *
 * Official prompt and option text are opaque source content. Render them verbatim:
 * never trim, normalize whitespace, paraphrase, or reconstruct them with generated text.
 */
data class StudyQuestion(
    val id: Long,
    val statement: String,
    val options: List<StudyQuestionOption>,
    val subject: String,
    val examName: String,
    val institution: String,
    val year: Int,
    val origin: String,
    val reviewStatus: String,
    val source: OfficialQuestionSource,
)

/** Mirrors one object in the database options JSON array: { "id": "...", "text": "..." }. */
data class StudyQuestionOption(
    val id: String,
    val text: String,
)

/**
 * Provenance fields stored directly on study_questions.
 * originalPageImagePath is a private Storage object path, not a public URL.
 */
data class OfficialQuestionSource(
    val sourceUrl: String,
    val rightsHolder: String,
    val licenseStatus: String,
    val licenseProofUrl: String?,
    val rightsBasis: String?,
    val documentSha256: String?,
    val pageNumber: Int?,
    val questionNumber: Int?,
    val fingerprint: String?,
    val originalPageImagePath: String?,
    val originalPageImageUrl: String?,
)

/** Server-issued, user-bound, expiring token returned by begin_study_question_answer_attempts. */
data class StudyAnswerAttempt(
    val questionId: Long,
    val attemptId: String,
)

/** Result returned only by the attempt-bound check_study_question_answer RPC. */
data class StudyAnswerCheckResult(
    val correct: Boolean,
    val explanation: String,
    val replayed: Boolean,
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

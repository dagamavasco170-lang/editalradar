package br.com.editalradar.app.study

/**
 * Boundary to the existing Supabase question bank.
 *
 * Implementations must use the current user's authenticated access token and let
 * database grants/RLS enforce visibility. Never ship a service-role key in Android.
 * The answer table is not a client-readable data source: correctness is returned only
 * by the server-issued, single-use answer-attempt RPC flow.
 */
interface StudyQuestionRepository {
    suspend fun getQuestion(questionId: Long): StudyQuestion?

    /**
     * Requests server-owned attempts for one or more questions (maximum 80).
     * The database binds every attempt to auth.uid(); callers must not fabricate IDs.
     */
    suspend fun beginAnswerAttempts(questionIds: List<Long>): List<StudyAnswerAttempt>

    /**
     * Consumes the matching server-issued attempt and returns the authoritative result.
     * A retry with the same selection is idempotent; changing the selection is rejected.
     */
    suspend fun checkAnswer(
        questionId: Long,
        selectedOptionId: String,
        attemptId: String,
    ): StudyAnswerCheckResult

    /**
     * Registers a successful native answer in the WebView-owned local progress state.
     * The acknowledgement does not mean the asynchronous Supabase sync has completed.
     */
    suspend fun recordAnswerProgress(
        questionId: Long,
        selectedOptionId: String,
        correct: Boolean,
        origin: String,
        attemptId: String,
    )
}

/**
 * Small presentation-state reducer kept free of Android and network dependencies,
 * so loading/empty/error/content transitions can be unit-tested independently.
 */
object StudyQuestionStateReducer {
    fun loading(): StudyQuestionUiState = StudyQuestionUiState.Loading

    fun loaded(question: StudyQuestion?): StudyQuestionUiState =
        if (question == null) {
            StudyQuestionUiState.Empty
        } else {
            StudyQuestionUiState.Content(question = question)
        }

    fun failed(message: String): StudyQuestionUiState = StudyQuestionUiState.Error(message = message)

    fun select(
        current: StudyQuestionUiState,
        optionId: String,
    ): StudyQuestionUiState {
        if (current !is StudyQuestionUiState.Content || !current.submissionEnabled) {
            return current
        }
        if (current.question.options.none { it.id == optionId }) {
            return current
        }
        return current.copy(selectedOptionId = optionId)
    }
}

package br.com.editalradar.app.study

/**
 * Boundary to the current question bank. Implementations must rely on the existing
 * Supabase schema/RLS and the authenticated user's session; never embed service-role
 * credentials in the Android client.
 */
interface StudyQuestionRepository {
    suspend fun getQuestion(questionId: String): StudyQuestion?

    suspend fun getAnswerKey(questionId: String): OfficialAnswerKey?

    suspend fun submitAnswer(submission: StudyAnswerSubmission)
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

    fun failed(
        message: String,
    ): StudyQuestionUiState = StudyQuestionUiState.Error(message = message)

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

package br.com.editalradar.app.study

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * Native route for one database-backed question.
 *
 * Authentication remains in the existing WebView-backed repository. The route
 * receives only the question ID and server-issued attempt ID; it never reads an
 * answer key or handles Supabase credentials.
 */
@Suppress("ktlint:standard:function-naming")
@Composable
fun NativeStudyQuestionRoute(
    questionId: Long,
    repository: StudyQuestionRepository,
    onBack: () -> Unit,
) {
    var question by remember(questionId) { mutableStateOf<StudyQuestion?>(null) }
    var selectedOptionId by remember(questionId) { mutableStateOf<String?>(null) }
    var attemptId by remember(questionId) { mutableStateOf<String?>(null) }
    var result by remember(questionId) { mutableStateOf<StudyAnswerCheckResult?>(null) }
    var progressSaved by remember(questionId) { mutableStateOf(false) }
    var error by remember(questionId) { mutableStateOf<String?>(null) }
    var loading by remember(questionId) { mutableStateOf(true) }
    var submitting by remember(questionId) { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    suspend fun loadQuestion() {
        loading = true
        error = null
        attemptId = null
        selectedOptionId = null
        result = null
        progressSaved = false
        try {
            question = repository.getQuestion(questionId)
            if (question == null) {
                error = "Questão não encontrada ou indisponível para estudo."
            } else {
                attemptId =
                    repository
                        .beginAnswerAttempts(listOf(questionId))
                        .firstOrNull { it.questionId == questionId }
                        ?.attemptId
                if (attemptId == null) {
                    error = "Não foi possível iniciar uma tentativa autenticada para esta questão."
                }
            }
        } catch (exception: CancellationException) {
            throw exception
        } catch (exception: Exception) {
            error = exception.message?.take(240)
                ?: "Não foi possível carregar a questão."
        } finally {
            loading = false
        }
    }

    LaunchedEffect(questionId, repository) {
        loadQuestion()
    }

    MaterialTheme {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = MaterialTheme.colorScheme.background,
        ) {
            Column(
                modifier = Modifier.fillMaxSize(),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    TextButton(onClick = onBack) { Text("Voltar") }
                    Text(
                        text = "Estudo • questão oficial",
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface,
                    )
                }

                if (loading) {
                    Column(
                        modifier = Modifier.fillMaxSize(),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                    ) {
                        CircularProgressIndicator()
                        Spacer(Modifier.height(12.dp))
                        Text("Carregando questão oficial…")
                    }
                } else if (question == null) {
                    Column(
                        modifier = Modifier.fillMaxSize().padding(24.dp),
                        verticalArrangement = Arrangement.Center,
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text(error ?: "Questão indisponível.")
                        OutlinedButton(
                            onClick = { scope.launch { loadQuestion() } },
                            enabled = !loading,
                        ) {
                            Text(if (loading) "Carregando…" else "Tentar novamente")
                        }
                        OutlinedButton(onClick = onBack) { Text("Voltar ao estudo") }
                    }
                } else {
                    StudyQuestionScreen(
                        question = question!!,
                        selectedOptionId = selectedOptionId,
                        onOptionSelected = { selectedOptionId = it },
                        modifier = Modifier.weight(1f),
                        selectionEnabled = attemptId != null && result == null && !submitting,
                    )

                    if (error != null) {
                        Column(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text(
                                text = error!!,
                                color = MaterialTheme.colorScheme.error,
                                style = MaterialTheme.typography.bodySmall,
                            )
                            if (attemptId == null) {
                                OutlinedButton(
                                    onClick = { scope.launch { loadQuestion() } },
                                    enabled = !loading,
                                ) {
                                    Text(if (loading) "Carregando…" else "Gerar nova tentativa")
                                }
                            }
                        }
                    }
                    result?.let { checked ->
                        Column(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text(
                                text = if (checked.correct) "Resposta correta" else "Resposta incorreta",
                                color = if (checked.correct) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error,
                                style = MaterialTheme.typography.titleMedium,
                            )
                            if (checked.explanation.isNotEmpty()) {
                                Text(checked.explanation, style = MaterialTheme.typography.bodyMedium)
                            }
                            if (progressSaved) {
                                Text(
                                    "Resposta registrada na área de estudos.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }

                    if (result != null && !progressSaved) {
                        OutlinedButton(
                            onClick = {
                                val checked = result ?: return@OutlinedButton
                                val selected = selectedOptionId ?: return@OutlinedButton
                                val attempt = attemptId ?: return@OutlinedButton
                                submitting = true
                                error = null
                                scope.launch {
                                    try {
                                        repository.recordAnswerProgress(
                                            questionId = questionId,
                                            selectedOptionId = selected,
                                            correct = checked.correct,
                                            origin = question?.origin ?: "licensed",
                                            attemptId = attempt,
                                        )
                                        progressSaved = true
                                    } catch (exception: CancellationException) {
                                        throw exception
                                    } catch (exception: Exception) {
                                        error = exception.message?.take(240)
                                            ?: "Não foi possível salvar o histórico."
                                    } finally {
                                        submitting = false
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                            enabled = !submitting,
                        ) {
                            Text(if (submitting) "Salvando histórico…" else "Tentar salvar no histórico")
                        }
                    }

                    Button(
                        onClick = {
                            val selected = selectedOptionId ?: return@Button
                            val attempt = attemptId ?: return@Button
                            submitting = true
                            error = null
                            scope.launch {
                                try {
                                    val checked = repository.checkAnswer(questionId, selected, attempt)
                                    result = checked
                                    repository.recordAnswerProgress(
                                        questionId = questionId,
                                        selectedOptionId = selected,
                                        correct = checked.correct,
                                        origin = question?.origin ?: "licensed",
                                        attemptId = attempt,
                                    )
                                    progressSaved = true
                                } catch (exception: CancellationException) {
                                    throw exception
                                } catch (exception: Exception) {
                                    error = exception.message?.take(240)
                                        ?: "Não foi possível corrigir a resposta."
                                } finally {
                                    submitting = false
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                        enabled = selectedOptionId != null && attemptId != null && result == null && !submitting,
                    ) {
                        Text(if (submitting) "Corrigindo…" else "Responder")
                    }
                }
            }
        }
    }
}

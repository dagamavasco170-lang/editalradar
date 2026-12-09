package br.com.editalradar.app

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

internal data class NativeDashboardMilestone(
    val id: String,
    val label: String,
    val title: String,
    val organization: String,
    val date: String,
)

internal data class NativeDashboardSummary(
    val catalogCount: Int = 0,
    val favoriteCount: Int = 0,
    val completedTasks: Int = 0,
    val totalTasks: Int = 0,
    val milestones: List<NativeDashboardMilestone> = emptyList(),
) {
    val taskProgressPercent: Int
        get() =
            if (totalTasks <= 0) {
                0
            } else {
                (completedTasks * 100 / totalTasks).coerceIn(0, 100)
            }
}

@Suppress("ktlint:standard:function-naming")
@Composable
internal fun NativeDashboardScreen(
    summary: NativeDashboardSummary,
    darkTheme: Boolean = false,
    onOpenContests: () -> Unit,
    onOpenStudy: () -> Unit,
    onOpenFavorites: () -> Unit,
) {
    MaterialTheme(colorScheme = if (darkTheme) darkColorScheme() else lightColorScheme()) {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = MaterialTheme.colorScheme.background,
        ) {
            LazyColumn(
                modifier = Modifier.fillMaxSize().padding(horizontal = 20.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                item {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(top = 24.dp),
                    ) {
                        Text(
                            text = "Seu próximo passo começa aqui",
                            style = MaterialTheme.typography.headlineSmall,
                            fontWeight = FontWeight.Bold,
                        )
                        Spacer(Modifier.height(6.dp))
                        Text(
                            text = "Acompanhe oportunidades e mantenha sua preparação em movimento.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        DashboardMetricCard(
                            label = "Concursos",
                            value = summary.catalogCount.toString(),
                            modifier = Modifier.weight(1f),
                            description = "Consultar concursos",
                            onClick = onOpenContests,
                        )
                        DashboardMetricCard(
                            label = "Favoritos",
                            value = summary.favoriteCount.toString(),
                            modifier = Modifier.weight(1f),
                            description = "Consultar favoritos",
                            onClick = onOpenFavorites,
                        )
                    }
                }
                item {
                    Card(
                        colors =
                            CardDefaults.cardColors(
                                containerColor = MaterialTheme.colorScheme.surfaceContainer,
                            ),
                    ) {
                        Column(
                            modifier = Modifier.fillMaxWidth().padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text(
                                text = "Rotina de preparação",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.SemiBold,
                            )
                            Text(
                                text =
                                    if (summary.totalTasks > 0) {
                                        "${summary.completedTasks} de ${summary.totalTasks} tarefas concluídas"
                                    } else {
                                        "Organize suas próximas sessões na Área de Estudos."
                                    },
                                style = MaterialTheme.typography.bodyMedium,
                            )
                            if (summary.totalTasks > 0) {
                                LinearProgressIndicator(
                                    progress = { summary.taskProgressPercent / 100f },
                                    modifier =
                                        Modifier.fillMaxWidth().semantics {
                                            contentDescription =
                                                "Progresso da rotina: ${summary.taskProgressPercent} por cento"
                                        },
                                )
                            }
                            OutlinedButton(
                                onClick = onOpenStudy,
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text("Abrir Área de Estudos")
                            }
                        }
                    }
                }
                item {
                    Text(
                        text = "Próximos prazos e etapas",
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold,
                    )
                }
                if (summary.milestones.isEmpty()) {
                    item {
                        Card {
                            Text(
                                text = "Nenhum prazo ou etapa futura identificado no catálogo atualizado.",
                                modifier = Modifier.fillMaxWidth().padding(16.dp),
                                style = MaterialTheme.typography.bodyMedium,
                            )
                        }
                    }
                } else {
                    items(summary.milestones, key = { it.id }) { milestone ->
                        Card {
                            Column(
                                modifier = Modifier.fillMaxWidth().padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Text(
                                    text = milestone.label,
                                    style = MaterialTheme.typography.labelLarge,
                                    color = MaterialTheme.colorScheme.primary,
                                )
                                Text(
                                    text = milestone.title,
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.SemiBold,
                                )
                                Text(
                                    text = milestone.organization,
                                    style = MaterialTheme.typography.bodyMedium,
                                )
                                Text(
                                    text = milestone.date,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
                item { Spacer(Modifier.height(12.dp)) }
            }
        }
    }
}

@Suppress("ktlint:standard:function-naming")
@Composable
private fun DashboardMetricCard(
    label: String,
    value: String,
    modifier: Modifier,
    description: String,
    onClick: () -> Unit,
) {
    Card(
        modifier = modifier.semantics { contentDescription = "$label: $value. $description" },
        onClick = onClick,
        colors =
            CardDefaults.cardColors(
                containerColor = MaterialTheme.colorScheme.surfaceContainer,
            ),
    ) {
        Column(
            modifier = Modifier.fillMaxWidth().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(
                text = value,
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold,
            )
            Text(text = label, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

package br.com.editalradar.app

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/** Observable state shared by Activity services and the Compose header. */
internal class NativeHeaderState {
    var statusText by mutableStateOf("Preparando seu EditalRadar…")
    var statusTextColor by mutableStateOf(android.graphics.Color.WHITE)
    var statusBackgroundColor by mutableStateOf(android.graphics.Color.rgb(24, 105, 87))
    var updateText by mutableStateOf("Atualizações")
    var updateEnabled by mutableStateOf(true)
    var updateDescription by mutableStateOf("Verificar atualizações do EditalRadar")
    var updateTextColor by mutableStateOf(android.graphics.Color.WHITE)
    var updateBackgroundColor by mutableStateOf(android.graphics.Color.rgb(32, 75, 116))
    var darkThemeEnabled by mutableStateOf(false)
    var pageLoadProgress by mutableStateOf(0)
    var isPageLoading by mutableStateOf(false)
    var pageLoadIndicatorColor by mutableStateOf(android.graphics.Color.rgb(33, 151, 115))
}

@Composable
internal fun EditalRadarNativeHeader(
    state: NativeHeaderState,
    onRetry: () -> Unit,
    onUpdate: () -> Unit
) {
    MaterialTheme {
        Surface(
            modifier = Modifier.fillMaxWidth(),
            color = Color(state.statusBackgroundColor)
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = state.statusText,
                        color = Color(state.statusTextColor),
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.Medium,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier
                            .weight(1f)
                            .clickable(onClick = onRetry)
                            .semantics {
                                contentDescription = "Estado da conexão. Toque para tentar novamente."
                            }
                            .padding(horizontal = 16.dp, vertical = 10.dp)
                    )
                    Button(
                        onClick = onUpdate,
                        enabled = state.updateEnabled,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = Color(state.updateBackgroundColor),
                            contentColor = Color(state.updateTextColor)
                        ),
                        modifier = Modifier
                            .heightIn(min = 48.dp)
                            .widthIn(min = 112.dp)
                            .semantics { contentDescription = state.updateDescription }
                            .padding(end = 4.dp)
                    ) {
                        Text(text = state.updateText, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                }
                if (state.isPageLoading) {
                    val progressPercent = state.pageLoadProgress.coerceIn(0, 100)
                    LinearProgressIndicator(
                        progress = { progressPercent / 100f },
                        modifier = Modifier
                            .fillMaxWidth()
                            .semantics {
                                contentDescription = "Carregando EditalRadar: $progressPercent%"
                            },
                        color = Color(state.pageLoadIndicatorColor),
                        trackColor = Color(state.statusBackgroundColor).copy(alpha = 0.22f)
                    )
                }
            }
        }
    }
}

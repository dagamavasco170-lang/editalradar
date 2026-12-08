package br.com.editalradar.app

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.sp

internal enum class NativeAppDestination(
    val route: String,
    val label: String,
    val glyph: String,
) {
    HOME("inicio", "Início", "⌂"),
    CONTESTS("concursos", "Concursos", "▦"),
    STUDY("estudos", "Estudos", "◷"),
    FAVORITES("favoritos", "Favoritos", "♡"),
    COMPARE("comparar", "Comparar", "⇄"),
    ALERTS("avisos", "Avisos", "♧");

    companion object {
        fun fromPage(page: String): NativeAppDestination =
            when (page) {
                "inicio" -> HOME
                "concursos", "detalhes", "admin" -> CONTESTS
                "estudos" -> STUDY
                "favoritos" -> FAVORITES
                "comparar" -> COMPARE
                "avisos" -> ALERTS
                else -> CONTESTS
            }
    }
}

@Composable
internal fun NativeAppNavigationBar(
    selectedRoute: String,
    onDestinationSelected: (NativeAppDestination) -> Unit,
) {
    MaterialTheme {
        NavigationBar(modifier = Modifier.fillMaxWidth()) {
            NativeAppDestination.entries.forEach { destination ->
                NavigationBarItem(
                    selected = selectedRoute == destination.route,
                    onClick = { onDestinationSelected(destination) },
                    icon = {
                        Text(
                            text = destination.glyph,
                            style = MaterialTheme.typography.titleMedium,
                        )
                    },
                    label = {
                        Text(
                            text = destination.label,
                            maxLines = 1,
                            overflow = TextOverflow.Clip,
                            fontSize = 9.sp,
                        )
                    },
                    alwaysShowLabel = true,
                )
            }
        }
    }
}

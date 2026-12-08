package br.com.editalradar.app

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow

internal enum class NativeAppDestination(
    val route: String,
    val label: String,
    val glyph: String,
) {
    HOME("inicio", "Início", "⌂"),
    CONTESTS("concursos", "Concursos", "▦"),
    STUDY("estudos", "Estudos", "◷"),
    FAVORITES("favoritos", "Favoritos", "♡"),
    COMPARE("comparar", "Comparar", "⇄"), ;

    companion object {
        fun fromPage(page: String): NativeAppDestination? =
            when (page) {
                "inicio" -> HOME
                "concursos", "detalhes" -> CONTESTS
                "estudos" -> STUDY
                "favoritos" -> FAVORITES
                "comparar" -> COMPARE
                else -> null
            }
    }
}

@Suppress("ktlint:standard:function-naming")
@Composable
internal fun NativeAppNavigationBar(
    selectedRoute: String,
    darkTheme: Boolean,
    onDestinationSelected: (NativeAppDestination) -> Unit,
) {
    MaterialTheme(colorScheme = if (darkTheme) darkColorScheme() else lightColorScheme()) {
        NavigationBar(
            modifier = Modifier.fillMaxWidth(),
            containerColor = MaterialTheme.colorScheme.surface,
            contentColor = MaterialTheme.colorScheme.onSurface,
            windowInsets = WindowInsets(0, 0, 0, 0),
        ) {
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
                            overflow = TextOverflow.Ellipsis,
                            style = MaterialTheme.typography.labelSmall,
                        )
                    },
                    alwaysShowLabel = true,
                )
            }
        }
    }
}

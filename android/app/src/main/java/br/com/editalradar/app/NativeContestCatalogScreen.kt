package br.com.editalradar.app

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay

@Suppress("ktlint:standard:function-naming")
@Composable
internal fun NativeContestCatalogScreen(
    page: NativeCatalogPage,
    detail: NativeContestDetail?,
    detailLoading: Boolean,
    favoritesOnly: Boolean,
    darkTheme: Boolean,
    refreshKey: Int,
    onRequestPage: (NativeCatalogFilters, Int, Boolean) -> Unit,
    onOpenContest: (String) -> Unit,
    onBackFromDetail: () -> Unit,
    onOpenOfficialSource: (String) -> Unit,
) {
    var query by rememberSaveable { mutableStateOf("") }
    var nivel by rememberSaveable { mutableStateOf("Todos os níveis") }
    var esfera by rememberSaveable { mutableStateOf("Todas as esferas") }
    var estado by rememberSaveable { mutableStateOf("Todos os estados") }
    var localidade by rememberSaveable { mutableStateOf("Todas as cidades") }
    var situacao by rememberSaveable { mutableStateOf("Todas as situações") }
    var ocultarPreliminares by rememberSaveable { mutableStateOf(false) }
    var sortMode by rememberSaveable { mutableStateOf("catalog") }
    var currentPage by rememberSaveable { mutableStateOf(1) }

    val filters =
        NativeCatalogFilters(
            query = query,
            nivel = nivel,
            esfera = esfera,
            estado = estado,
            localidade = localidade,
            situacao = situacao,
            ocultarPreliminares = ocultarPreliminares,
            sortMode = sortMode,
        )

    LaunchedEffect(favoritesOnly) {
        currentPage = 1
    }
    LaunchedEffect(filters, currentPage, favoritesOnly, refreshKey) {
        delay(220)
        onRequestPage(filters, currentPage, favoritesOnly)
    }

    MaterialTheme(colorScheme = if (darkTheme) darkColorScheme() else lightColorScheme()) {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = MaterialTheme.colorScheme.background,
        ) {
            when {
                detail != null -> {
                    NativeContestDetailContent(
                        detail = detail,
                        darkTheme = darkTheme,
                        onBack = onBackFromDetail,
                        onOpenOfficialSource = onOpenOfficialSource,
                    )
                }
                detailLoading -> {
                    Box(
                        modifier = Modifier.fillMaxSize(),
                        contentAlignment = Alignment.Center,
                    ) {
                        CircularProgressIndicator()
                    }
                }
                else -> {
                    LazyColumn(
                        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        item {
                            Column(
                                modifier = Modifier.fillMaxWidth().padding(top = 20.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Text(
                                    text = if (favoritesOnly) "Seus favoritos" else "Concursos",
                                    style = MaterialTheme.typography.headlineSmall,
                                    fontWeight = FontWeight.Bold,
                                )
                                Text(
                                    text =
                                        if (favoritesOnly) {
                                            "Acompanhe as oportunidades que você salvou."
                                        } else {
                                            "Pesquise e filtre oportunidades do catálogo atualizado."
                                        },
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                        item {
                            OutlinedTextField(
                                value = query,
                                onValueChange = {
                                    query = it.take(120)
                                    currentPage = 1
                                },
                                modifier = Modifier.fillMaxWidth(),
                                label = { Text("Buscar concurso, órgão ou cargo") },
                                singleLine = true,
                            )
                        }
                        item {
                            Card(
                                colors =
                                    CardDefaults.cardColors(
                                        containerColor = MaterialTheme.colorScheme.surfaceContainer,
                                    ),
                            ) {
                                Column(
                                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Text(
                                            text = "Filtros",
                                            style = MaterialTheme.typography.titleMedium,
                                            fontWeight = FontWeight.SemiBold,
                                        )
                                        TextButton(
                                            onClick = {
                                                query = ""
                                                nivel = "Todos os níveis"
                                                esfera = "Todas as esferas"
                                                estado = "Todos os estados"
                                                localidade = "Todas as cidades"
                                                situacao = "Todas as situações"
                                                ocultarPreliminares = false
                                                sortMode = "catalog"
                                                currentPage = 1
                                            },
                                        ) {
                                            Text("Limpar")
                                        }
                                    }
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        NativeCatalogDropdown(
                                            label = "Escolaridade",
                                            selected = nivel,
                                            options = page.levels,
                                            modifier = Modifier.weight(1f),
                                            onSelected = {
                                                nivel = it
                                                currentPage = 1
                                            },
                                        )
                                        NativeCatalogDropdown(
                                            label = "Esfera",
                                            selected = esfera,
                                            options =
                                                listOf(
                                                    "Todas as esferas",
                                                    "Federal",
                                                    "Estadual",
                                                    "Municipal",
                                                ),
                                            modifier = Modifier.weight(1f),
                                            onSelected = {
                                                esfera = it
                                                currentPage = 1
                                            },
                                        )
                                    }
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        NativeCatalogDropdown(
                                            label = "Estado",
                                            selected = estado,
                                            options = page.states,
                                            modifier = Modifier.weight(1f),
                                            onSelected = {
                                                estado = it
                                                currentPage = 1
                                            },
                                        )
                                        NativeCatalogDropdown(
                                            label = "Cidade",
                                            selected = localidade,
                                            options = page.cities,
                                            modifier = Modifier.weight(1f),
                                            onSelected = {
                                                localidade = it
                                                currentPage = 1
                                            },
                                        )
                                    }
                                    NativeCatalogDropdown(
                                        label = "Situação",
                                        selected = situacao,
                                        options =
                                            listOf(
                                                "Todas as situações",
                                                "Pré-edital / anunciado",
                                                "Inscrições abertas",
                                                "Inscrições encerradas",
                                                "Provas / resultados",
                                            ),
                                        modifier = Modifier.fillMaxWidth(),
                                        onSelected = {
                                            situacao = it
                                            currentPage = 1
                                        },
                                    )
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Checkbox(
                                            checked = ocultarPreliminares,
                                            onCheckedChange = {
                                                ocultarPreliminares = it
                                                currentPage = 1
                                            },
                                        )
                                        Text(
                                            text = "Ocultar registros preliminares",
                                            style = MaterialTheme.typography.bodyMedium,
                                        )
                                    }
                                    NativeCatalogDropdown(
                                        label = "Ordenação",
                                        selected = sortLabel(sortMode),
                                        options =
                                            listOf(
                                                "Ordem do catálogo",
                                                "Prazo de inscrição",
                                                "Maior remuneração",
                                                "Maior número de vagas",
                                                "Situação",
                                                "Nome do cargo",
                                            ),
                                        modifier = Modifier.fillMaxWidth(),
                                        onSelected = {
                                            sortMode = sortValue(it)
                                            currentPage = 1
                                        },
                                    )
                                }
                            }
                        }
                        item {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Column {
                                    Text(
                                        text = "${page.total} registros",
                                        style = MaterialTheme.typography.titleMedium,
                                        fontWeight = FontWeight.SemiBold,
                                    )
                                    Text(
                                        text = "Página ${page.page} de ${page.pageCount}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                if (page.isLoading) CircularProgressIndicator()
                            }
                        }
                        if (page.error.isNotBlank()) {
                            item {
                                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text(
                                        text = page.error,
                                        modifier = Modifier.semantics { contentDescription = "Erro do catálogo: ${page.error}" },
                                        color = MaterialTheme.colorScheme.error,
                                    )
                                    OutlinedButton(
                                        onClick = { onRequestPage(filters, currentPage, favoritesOnly) },
                                        enabled = !page.isLoading,
                                    ) {
                                        Text("Tentar novamente")
                                    }
                                }
                            }
                        }
                        if (!page.isLoading && page.items.isEmpty() && page.error.isBlank()) {
                            item {
                                Card {
                                    Text(
                                        text =
                                            if (favoritesOnly) {
                                                "Nenhum favorito corresponde a esses filtros."
                                            } else {
                                                "Nenhum concurso corresponde a esses filtros."
                                            },
                                        modifier = Modifier.fillMaxWidth().padding(18.dp),
                                        style = MaterialTheme.typography.bodyMedium,
                                    )
                                }
                            }
                        }
                        items(page.items, key = { it.id }) { item ->
                            NativeCatalogResultCard(
                                item = item,
                                onClick = { onOpenContest(item.id) },
                            )
                        }
                        item {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(bottom = 20.dp),
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                OutlinedButton(
                                    onClick = { currentPage = (currentPage - 1).coerceAtLeast(1) },
                                    enabled = currentPage > 1 && !page.isLoading,
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Text("Página anterior")
                                }
                                Button(
                                    onClick = { currentPage = (currentPage + 1).coerceAtMost(page.pageCount) },
                                    enabled = currentPage < page.pageCount && !page.isLoading,
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Text("Próxima página")
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun formatCatalogDate(value: String): String {
    val match = Regex("^(\\\\d{4})-(\\\\d{2})-(\\\\d{2})$").matchEntire(value) ?: return value
    return "${match.groupValues[3]}/${match.groupValues[2]}/${match.groupValues[1]}"
}

private fun registrationStatusLabel(value: String): String =
    when (value) {
        "open" -> "Inscrições abertas (fonte e período validados)"
        "upcoming" -> "Inscrições previstas"
        "closed" -> "Inscrições encerradas (fonte e período validados)"
        "review" -> "Datas mencionadas — exigem conferência"
        else -> "Não informado nesta ficha"
    }

private fun sortLabel(value: String): String =
    when (value) {
        "deadline" -> "Prazo de inscrição"
        "salary" -> "Maior remuneração"
        "vacancies" -> "Maior número de vagas"
        "status" -> "Situação"
        "cargo" -> "Nome do cargo"
        else -> "Ordem do catálogo"
    }

private fun sortValue(label: String): String =
    when (label) {
        "Prazo de inscrição" -> "deadline"
        "Maior remuneração" -> "salary"
        "Maior número de vagas" -> "vacancies"
        "Situação" -> "status"
        "Nome do cargo" -> "cargo"
        else -> "catalog"
    }

@Suppress("ktlint:standard:function-naming")
@Composable
private fun NativeCatalogDropdown(
    label: String,
    selected: String,
    options: List<String>,
    modifier: Modifier = Modifier,
    onSelected: (String) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    Box(modifier = modifier) {
        OutlinedButton(
            onClick = { expanded = true },
            modifier = Modifier.fillMaxWidth(),
        ) {
            Text(
                text = "$label: $selected",
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                style = MaterialTheme.typography.labelMedium,
            )
        }
        DropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
            modifier = Modifier.heightIn(max = 360.dp).widthIn(max = 320.dp),
        ) {
            options.distinct().forEach { option ->
                DropdownMenuItem(
                    text = { Text(option, maxLines = 2, overflow = TextOverflow.Ellipsis) },
                    onClick = {
                        expanded = false
                        onSelected(option)
                    },
                )
            }
        }
    }
}

@Suppress("ktlint:standard:function-naming")
@Composable
private fun NativeCatalogResultCard(
    item: NativeCatalogItem,
    onClick: () -> Unit,
) {
    Card(
        onClick = onClick,
        modifier =
            Modifier.fillMaxWidth().semantics {
                contentDescription = "Abrir concurso: ${item.cargo}"
            },
        colors =
            CardDefaults.cardColors(
                containerColor = MaterialTheme.colorScheme.surfaceContainer,
            ),
    ) {
        Column(
            modifier = Modifier.fillMaxWidth().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            if (item.sigla.isNotBlank()) {
                Text(
                    text = item.sigla,
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.primary,
                )
            }
            Text(
                text = item.cargo,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
            )
            Text(text = item.orgao, style = MaterialTheme.typography.bodyMedium)
            Text(
                text = item.status,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.primary,
            )
            Text(
                text = "${item.nivel} · ${item.esfera} · ${item.localidade}/${item.estado}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Text(
                text =
                    "Vagas: ${item.vagas}" +
                        if (item.remuneracao.isNotBlank()) " · ${item.remuneracao}" else "",
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.Medium,
            )
            if (item.preliminar) {
                Text(
                    text = "Registro preliminar · confirme na fonte oficial",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.tertiary,
                )
            }
        }
    }
}

@Suppress("ktlint:standard:function-naming")
@Composable
private fun NativeContestDetailContent(
    detail: NativeContestDetail,
    darkTheme: Boolean,
    onBack: () -> Unit,
    onOpenOfficialSource: (String) -> Unit,
) {
    MaterialTheme(colorScheme = if (darkTheme) darkColorScheme() else lightColorScheme()) {
        Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            LazyColumn(
                modifier = Modifier.fillMaxSize().padding(horizontal = 18.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                item {
                    TextButton(onClick = onBack, modifier = Modifier.padding(top = 8.dp)) {
                        Text("← Voltar para concursos")
                    }
                    if (detail.sigla.isNotBlank()) {
                        Text(
                            text = detail.sigla,
                            color = MaterialTheme.colorScheme.primary,
                            style = MaterialTheme.typography.labelLarge,
                        )
                    }
                    Text(
                        text = detail.cargo,
                        style = MaterialTheme.typography.headlineSmall,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        text = detail.orgao + if (detail.vinculo.isNotBlank()) " · ${detail.vinculo}" else "",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = detail.status,
                        style = MaterialTheme.typography.titleSmall,
                        color = MaterialTheme.colorScheme.primary,
                    )
                    if (detail.preliminar) {
                        Text(
                            text = "Registro preliminar · confirme na fonte oficial",
                            color = MaterialTheme.colorScheme.tertiary,
                            style = MaterialTheme.typography.labelMedium,
                        )
                    }
                }
                item {
                    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer)) {
                        Column(
                            modifier = Modifier.fillMaxWidth().padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            NativeDetailField("Vagas", detail.vagas)
                            NativeDetailField("Remuneração", detail.remuneracao)
                            NativeDetailField("Escolaridade", detail.nivel)
                            NativeDetailField("Esfera", detail.esfera)
                            NativeDetailField(
                                "Localidade",
                                listOf(detail.localidade, detail.estado).filter { it.isNotBlank() }.joinToString(" · "),
                            )
                            NativeDetailField("Banca", detail.banca)
                        }
                    }
                }
                if (detail.atoOficial.isNotBlank()) {
                    item { NativeDetailSection(title = "Ato oficial", body = detail.atoOficial) }
                }
                if (detail.registrationStatus.isNotBlank() ||
                    detail.registrationStartDate.isNotBlank() ||
                    detail.registrationEndDate.isNotBlank()
                ) {
                    item {
                        Card {
                            Column(
                                modifier = Modifier.fillMaxWidth().padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Text("Inscrições", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                                NativeDetailField("Situação verificada", registrationStatusLabel(detail.registrationStatus))
                                NativeDetailField("Início informado", formatCatalogDate(detail.registrationStartDate))
                                NativeDetailField("Encerramento informado", formatCatalogDate(detail.registrationEndDate))
                                if (detail.registrationSourceUrl != null) {
                                    TextButton(onClick = { onOpenOfficialSource(detail.registrationSourceUrl) }) {
                                        Text("Conferir fonte oficial do prazo")
                                    }
                                }
                            }
                        }
                    }
                }
                if (detail.timeline.isNotEmpty() ||
                    detail.prazoInscricao.isNotBlank() ||
                    detail.dataProva.isNotBlank() ||
                    detail.dataResultado.isNotBlank()
                ) {
                    item {
                        Card {
                            Column(
                                modifier = Modifier.fillMaxWidth().padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Text("Cronograma e etapas", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                                detail.timeline.forEach { event ->
                                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                        Text(
                                            text = "${formatCatalogDate(event.date)} · ${event.label}",
                                            style = MaterialTheme.typography.bodyMedium,
                                            fontWeight = FontWeight.SemiBold,
                                        )
                                        if (event.origin.isNotBlank()) {
                                            Text(
                                                text = event.origin,
                                                style = MaterialTheme.typography.labelSmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                        }
                                        if (event.context.isNotBlank()) {
                                            Text(
                                                text = event.context,
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                        }
                                    }
                                }
                                NativeDetailField("Prazo de inscrição citado", detail.prazoInscricao)
                                NativeDetailField("Data da prova citada", detail.dataProva)
                                NativeDetailField("Resultado citado", detail.dataResultado)
                                Text(
                                    text =
                                        buildString {
                                            append(
                                                "As datas são extraídas do texto disponível na ficha.",
                                            )
                                            append(
                                                " Retificações e comunicados podem alterá-las;",
                                            )
                                            append(" confirme na fonte oficial.")
                                        },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
                if (detail.observacao.isNotBlank()) {
                    item { NativeDetailSection(title = "Informações da ficha", body = detail.observacao) }
                }
                item {
                    Card {
                        Column(
                            modifier = Modifier.fillMaxWidth().padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text("Fontes e documentos", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                            if (detail.sourceUrl != null) {
                                TextButton(onClick = { onOpenOfficialSource(detail.sourceUrl) }) {
                                    Text("Abrir fonte oficial")
                                }
                            }
                            if (detail.registrationUrl != null) {
                                TextButton(onClick = { onOpenOfficialSource(detail.registrationUrl) }) {
                                    Text("Acessar página oficial de inscrição")
                                }
                            }
                            if (detail.salarySourceUrl != null) {
                                TextButton(onClick = { onOpenOfficialSource(detail.salarySourceUrl) }) {
                                    Text("Conferir fonte da remuneração")
                                }
                            }
                            detail.documents.forEach { document ->
                                TextButton(onClick = { onOpenOfficialSource(document.url) }) {
                                    Text(document.title)
                                }
                            }
                            if (detail.sourceUrl == null &&
                                detail.registrationUrl == null &&
                                detail.salarySourceUrl == null &&
                                detail.documents.isEmpty()
                            ) {
                                Text(
                                    text = "Nenhum link oficial verificado está disponível nesta ficha.",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
                item { Spacer(Modifier.height(20.dp)) }
            }
        }
    }
}

@Suppress("ktlint:standard:function-naming")
@Composable
private fun NativeDetailSection(
    title: String,
    body: String,
) {
    Card {
        Column(
            modifier = Modifier.fillMaxWidth().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            Text(body, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Suppress("ktlint:standard:function-naming")
@Composable
private fun NativeDetailField(
    label: String,
    value: String,
) {
    if (value.isNotBlank()) {
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(value, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

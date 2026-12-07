# Videoaulas na Área de Estudos

A biblioteca web fica em `src/lib/video-lessons.js`. Cada registro contém o ID do YouTube, disciplina, assunto, título, canal e URL pública de origem.

No Android, a lista, os filtros e os controles são nativos em Jetpack Compose (`NativeStudyVideoLessonsScreen.kt`). O catálogo Kotlin espelha o catálogo web; o teste de resiliência compara os IDs para impedir divergência. Somente a superfície do player oficial é hospedada em uma WebView isolada dentro da tela Compose.

## Adicionar uma aula

1. Verifique manualmente se o vídeo é público, pertinente ao assunto e adequado para preparação de concursos.
2. Confirme o ID de 11 caracteres da URL do YouTube.
3. Acrescente o registro ao catálogo web e o correspondente registro Kotlin, mantendo IDs e metadados alinhados.
4. Execute os testes web, os testes instrumentados Android e a suíte principal.

O player usa `youtube-nocookie.com`, carrega somente depois de o aluno selecionar uma aula e não inicia reprodução automática. A WebView do player não recebe a ponte JavaScript nativa, bloqueia conteúdo misto, não aceita cookies de terceiros e permite somente a URL HTTPS de incorporação oficial `www.youtube-nocookie.com/embed/{videoId}`.

## Limites da incorporação

A incorporação depende das configurações do canal e das regras do YouTube. Não se deve baixar, retransmitir, remover marcas, ocultar controles ou contornar bloqueios do proprietário. Alguns criadores desativam a incorporação; nesses casos, o próprio YouTube pode impedir a reprodução dentro do EditalRadar.

## Progresso

A conclusão e a última aula selecionada são salvas localmente, com chave separada por conta: `localStorage` na web e `SharedPreferences` no Android. A sincronização entre dispositivos e a descoberta dinâmica pela YouTube Data API são evoluções futuras; nunca armazenar chaves de API no cliente.

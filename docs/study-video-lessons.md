# Videoaulas incorporadas na Área de Estudos

A biblioteca inicial de videoaulas fica em `src/lib/video-lessons.js`. Cada registro contém o identificador do YouTube, a disciplina, o assunto, o título, o canal e a URL pública de origem.

## Adicionar uma aula

1. Verifique manualmente se o vídeo é público, pertinente ao assunto e adequado para preparação de concursos.
2. Confirme o ID de 11 caracteres da URL do YouTube.
3. Acrescente o registro ao catálogo e mantenha a URL pública de origem.
4. Execute os testes `src/lib/video-lessons.test.js` e a suíte principal.

O player usa `youtube-nocookie.com`, carrega somente depois de o aluno selecionar uma aula e não inicia reprodução automática. O aplicativo Android exibe a mesma área dentro da WebView do sistema.

## Limites da incorporação

A incorporação depende das configurações do canal e das regras do YouTube. Não se deve baixar, retransmitir, remover marcas, ocultar controles ou contornar bloqueios do proprietário. Se a incorporação estiver desativada, o EditalRadar oferece a URL original como alternativa.

## Progresso

A conclusão e a última aula selecionada são salvas localmente, em chave separada por conta. A sincronização entre dispositivos e a descoberta dinâmica pela YouTube Data API são evoluções futuras; não armazenar chaves de API no cliente.

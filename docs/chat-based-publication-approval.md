# Aprovação de publicação pelo ChatGPT

## Objetivo

Uma única autorização explícita do responsável nesta conversa pode aprovar a publicação de um lote identificado de questões corrigidas. Não deve existir uma segunda confirmação humana no painel para os itens incluídos nesse lote.

A autorização é limitada ao lote e ao conteúdo apresentado no relatório. Não é uma autorização permanente para publicações futuras.

## Fluxo obrigatório

1. A auditoria compara cada enunciado, alternativa, elemento visual e gabarito com os documentos oficiais.
2. O sistema verifica proveniência, direitos de reutilização, hashes, imagens arquivadas, identidade do item e duplicidade.
3. O relatório apresenta os IDs, banca/concurso, número da questão, fonte, resposta e resultado dos gates. Itens com qualquer gate pendente ficam fora do lote elegível.
4. O sistema calcula um SHA-256 determinístico do manifesto do lote, incluindo para cada item: ID da importação, hash do PDF, página, número original, fingerprint, texto, alternativas, gabarito e fundamento de direitos.
5. O responsável autoriza explicitamente aquele manifesto nesta conversa.
6. Um adaptador autenticado registra a autorização uma única vez, com o hash do lote, IDs, instante, canal e identidade verificável do responsável.
7. O publicador consome a autorização em transação, confere novamente o hash atual de cada item e publica somente os itens autorizados que continuam passando todos os gates.
8. A autorização é marcada como consumida; retries são idempotentes e não podem publicar itens novos ou alterados.

## Segurança e auditoria

- A mensagem de autorização não deve ser convertida em `auth.uid()` fictício nem em uma confirmação booleana genérica.
- O backend precisa validar a identidade do responsável por um canal autenticado e vincular a aprovação ao hash exato do lote.
- O segredo de serviço nunca pode ser colocado no frontend, em prompts, no Git ou em logs.
- A RPC de publicação deve aceitar somente uma aprovação válida, não consumida, com escopo exato.
- Alteração de enunciado, alternativas, resposta, PDF, página, fingerprint ou direitos invalida a aprovação anterior.
- A autorização não substitui licenças, direitos de terceiros, fidelidade ao PDF, gabarito definitivo ou requisitos legais.
- Questões sem fonte verificável, sem imagem necessária, anuladas, duplicadas ou com divergência permanecem bloqueadas.
- O histórico de autorização e de publicação deve ser imutável.

## Integração pendente

A conexão atual de ferramentas permite inspecionar e administrar o projeto, mas não fornece uma identidade JWT do usuário desta conversa nem um canal de chamada autenticado para invocar a RPC de publicação no Supabase em nome dele. Portanto, ainda não é correto afirmar que uma mensagem no ChatGPT já pode ser usada diretamente como credencial de publicação.

Para ativar o fluxo, é necessário implantar um adaptador servidor-servidor com autenticação verificável do responsável e um canal de invocação acessível à automação. Até lá, a autorização pode ser registrada como intenção operacional nesta conversa, mas não deve ser tratada pelo banco como uma identidade autenticada nem provocar publicação automática.

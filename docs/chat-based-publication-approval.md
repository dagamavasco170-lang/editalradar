# Aprovação de publicação pelo ChatGPT

## Objetivo

Uma única autorização explícita do responsável nesta conversa pode aprovar a publicação de um lote identificado de questões corrigidas. Não deve existir uma segunda confirmação humana no painel para os itens incluídos nesse lote.

A autorização é limitada ao lote e ao conteúdo apresentado no relatório. Não é uma autorização permanente para publicações futuras.

## Canal de autorização proposto

O conector GitHub disponível nesta integração consegue criar commits autenticados em nome da conta conectada. O commit criado nesta sessão foi consultado pela API do GitHub e retornou o usuário do repositório como autor e committer. Isso oferece um caminho mais verificável do que tentar transformar uma mensagem do chat em um JWT Supabase.

Fluxo de autorização pretendido, depois que a implementação estiver ativa na branch principal:

1. O EditalRadar cria um manifesto imutável do lote, com IDs e hashes de conteúdo.
2. O relatório apresentado nesta conversa mostra os itens elegíveis, bloqueados e o SHA-256 do manifesto.
3. Após autorização explícita do responsável nesta conversa, a integração cria um arquivo de autorização no repositório, em caminho exclusivo e contendo apenas o ID do lote e o digest aprovado.
4. Um GitHub Actions workflow, disparado pelo push desse arquivo em `main`, valida a identidade do ator do evento (`github.actor`) contra o proprietário autorizado do repositório, verifica o caminho/branch e consulta novamente o manifesto no Supabase.
5. O backend compara o digest atual ao digest autorizado, registra o evento de autorização e executa a publicação em transação.
6. A autorização é consumida uma única vez; retries são idempotentes.

O workflow não deve confiar apenas em `author` ou `committer` declarados no conteúdo de um commit, pois esses campos podem ser definidos pelo cliente. A identidade de autorização deve vir do ator autenticado do evento GitHub e de uma allowlist explícita, além de validar o repositório, branch e caminho exatos.

## Fluxo de revisão e publicação

1. A auditoria compara enunciado, alternativas, elementos visuais e gabarito com os documentos oficiais.
2. O sistema verifica proveniência, direitos de reutilização, hashes, imagens arquivadas, identidade do item e duplicidade.
3. O relatório apresenta IDs, banca/concurso, número da questão, fonte, resposta e resultado dos gates. Itens com qualquer gate pendente ficam fora do lote elegível.
4. O sistema calcula um SHA-256 determinístico do manifesto, incluindo para cada item: ID da importação, hash do PDF, página, número original, fingerprint, texto, alternativas, gabarito e fundamento de direitos.
5. Uma autorização no chat cobre somente o manifesto exato exibido.
6. O publicador revalida os hashes e gates no banco, dentro de transação, antes de publicar.
7. O histórico de autorização e publicação fica imutável.

## Segurança e auditoria

- A mensagem do chat não é convertida em `auth.uid()` fictício nem em uma confirmação booleana genérica.
- O segredo de serviço Supabase permanece exclusivamente nos GitHub Actions Secrets; nunca vai ao frontend, ao repositório ou aos logs.
- O workflow aceita apenas eventos originados pelo ator autorizado, no repositório e branch esperados, para um arquivo de autorização no caminho reservado.
- O arquivo de autorização contém apenas identificador do lote e digest; não pode definir conteúdo, gabarito, status ou escopo adicional.
- A RPC de publicação aceita somente uma aprovação válida, não consumida, com escopo exato.
- Alteração de enunciado, alternativas, resposta, PDF, página, fingerprint ou direitos invalida a aprovação anterior.
- A autorização não substitui licenças, direitos de terceiros, fidelidade ao PDF, gabarito definitivo ou requisitos legais.
- Questões sem fonte verificável, sem imagem necessária, anuladas, duplicadas ou com divergência permanecem bloqueadas.
- O histórico de autorização e publicação deve ser imutável.

## Estado de implementação

O canal GitHub→Actions é tecnicamente plausível e o conector desta sessão demonstrou commits autenticados com o usuário proprietário como autor/committer. Ainda falta implementar e validar o workflow que verifica o ator do evento, a tabela de lotes/autorização e a RPC transacional de publicação. Não existe autorização ativa nem lote aprovado nesta etapa.

Até esses componentes passarem pelos testes de CI e homologação, nenhuma mensagem do chat deve disparar publicação direta. A migration de remediação atual continua separada da publicação e não define `published=true`.

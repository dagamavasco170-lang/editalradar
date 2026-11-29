# Sinalizações de qualidade de questões

## Fluxo do estudante
- Somente questões persistidas e publicadas em `study_questions` podem receber sinalizações autenticadas; a regra também é imposta por RLS no banco.
- O estudante escolhe uma categoria e descreve o problema (10–1.000 caracteres).
- A aplicação envia apenas a identidade da questão, categoria e relato; não copia automaticamente o enunciado nem dados pessoais adicionais.
- Um mesmo estudante não pode manter dois relatos pendentes da mesma categoria para a mesma questão.

## Revisão administrativa
- A fila mostra a questão, a origem e o relato.
- O administrador pode marcar a sinalização como analisada ou descartá-la, com observação opcional.
- A revisão não altera o gabarito nem publica uma nova versão da questão. Correções do conteúdo permanecem em fluxo administrativo próprio.

## Privacidade e autorização
- O estudante lê somente os próprios relatos.
- A administração lê e revisa a fila.
- A inserção exige sessão autenticada e o identificador do autor deve corresponder a `auth.uid()`.
- Relatos não são públicos e não concedem acesso ao gabarito.
- Questões locais sem identidade persistida não oferecem este recurso nesta etapa.

## Limites
- A fila é limitada a 100 itens por carregamento.
- As categorias são controladas por constraint SQL.
- A revisão é humana; não há aprovação automática, alteração automática de gabarito ou publicação automática.

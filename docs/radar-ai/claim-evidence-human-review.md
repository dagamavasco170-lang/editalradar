# Revisão humana da relação afirmação–evidência do Professor IA

## Estado da implementação na PR #382

O fluxo de revisão humana foi implementado na branch `ai/official-corpus-grounded-tutor`. A PR continua em Draft; a implementação ainda não foi publicada nem aplicada ao Supabase de produção.

O validador automático confirma apenas estrutura e correspondência literal exata entre cada citação e o snapshot da fonte. Ele **não** avalia implicação semântica, não atribui decisão pedagógica e não constitui aprovação administrativa. O campo `validation.passed` nunca substitui uma decisão humana.

## Unidade de revisão

A unidade mínima é uma afirmação individual, vinculada a:
- identificador do candidato e índice estável da afirmação;
- texto integral da afirmação, sem reescrita;
- cada evidência citada: `sourceId` e citação literal;
- snapshot imutável da fonte, URL e hash SHA-256;
- versão incremental da decisão humana e identidade do revisor.

A redação original da afirmação, a citação e o snapshot são imutáveis. Uma nova decisão gera outro evento com versão crescente; não sobrescreve o evento anterior.

## Decisões humanas

Cada afirmação pode receber uma das quatro decisões:
- `supported`: a evidência citada sustenta a afirmação no escopo e contexto apresentados;
- `contradicted`: a evidência citada contradiz a afirmação;
- `insufficient_evidence`: a evidência é ausente, irrelevante, ambígua, incompleta ou não permite concluir;
- `needs_specialist_review`: exige interpretação jurídica, normativa, técnica ou pedagógica que excede a competência declarada do revisor.

Regras de registro:
- `supported` e `contradicted` exigem pelo menos uma citação literal de oito ou mais caracteres, com `sourceId` correspondente e trecho presente exatamente no snapshot imutável.
- `insufficient_evidence` e `needs_specialist_review` podem ser registrados mesmo quando a evidência estiver ausente ou inválida; isso permite encerrar corretamente casos que não podem ser sustentados.
- Decisões diferentes de `supported` exigem justificativa de pelo menos 20 caracteres. Todas as justificativas têm limite de 2.000 caracteres.
- Uma decisão posterior do mesmo revisor ou de outro administrador cria uma nova versão do evento enquanto o candidato ainda estiver pendente.

## Procedimento do revisor

1. Abrir a fonte original e confirmar URL, hash, página e trecho quando disponíveis. Se a fonte não puder ser acessada ou sua integridade não puder ser confirmada, usar `insufficient_evidence`.
2. Ler a afirmação completa no contexto da resposta e da questão, sem se limitar à frase citada.
3. Conferir se a citação realmente implica, delimita ou contextualiza a afirmação. Uma citação literal verdadeira, mas sobre assunto diferente, não sustenta a afirmação.
4. Conferir qualificadores, exceções, datas, números, negações e o alcance da conclusão. Não completar lacunas com conhecimento presumido.
5. Registrar decisão e justificativa objetiva. Não marcar como sustentada apenas porque o trecho existe literalmente na fonte.
6. Revisar todas as afirmações. Uma resposta só recebe estado agregado `approved` quando todas as afirmações tiverem decisão humana `supported`.

## Estados agregados

- `pending`: ainda há afirmação sem decisão humana.
- `approved`: todas as afirmações foram explicitamente marcadas `supported` por revisor autorizado.
- `rejected`: ao menos uma afirmação foi marcada `contradicted`.
- `insufficient_evidence`: ao menos uma afirmação não pôde ser sustentada e nenhuma afirmação contradita tem precedência.
- `specialist_review_required`: ao menos uma afirmação exige especialista e nenhuma decisão de precedência maior foi registrada.
- `invalidated`: o snapshot atual da questão deixou de corresponder ao snapshot da candidata. A candidata e seus eventos são preservados para auditoria, mas ela sai da fila e nunca pode ser liberada.

A precedência que impede aprovação entre decisões pedagógicas é: `rejected`, `specialist_review_required`, `insufficient_evidence`, `pending`. Somente a ausência desses estados permite `approved`. `invalidated` é um estado separado de integridade/proveniência, não uma decisão pedagógica. Depois da invalidação, a mesma pessoa pode enviar novamente a mesma dúvida e gerar uma nova candidata vinculada ao snapshot atual; a linha antiga e seus eventos permanecem preservados.

## Segurança e persistência

A implementação inclui:
- `radar_ai_tutor_candidates`: resposta candidata, hash da solicitação, snapshot da fonte, hash do snapshot e estado agregado;
- `radar_ai_tutor_claim_review_events`: eventos append-only por afirmação, com decisão, justificativa, revisor, instante do servidor e versão;
- função `review_radar_ai_tutor_claim`: valida `auth.uid()`, papel administrativo em `app_metadata`, impede auto-revisão, verifica o índice, valida as evidências quando a decisão exige suporte/contradição e agrega decisões em transação;
- RLS habilitado e sem privilégios diretos de leitura/escrita para estudantes ou usuários anônimos;
- `service_role` recebe apenas `SELECT/INSERT` em candidatos, `SELECT` em eventos e `UPDATE` por coluna somente em `status`/`finalized_at`; não pode editar o texto da resposta, o snapshot nem os eventos;
- triggers que impedem mutação do conteúdo/snapshot e alteração/exclusão de eventos;
- fila administrativa acessada pela Edge Function após autenticação; a decisão é enviada com JWT do administrador para que o banco derive a identidade real do revisor;
- o autor do candidato não aparece como revisor elegível;
- estudante recebe somente estado pendente enquanto a revisão não terminar; respostas e afirmações não são expostas durante a espera;
- entrega apenas ao mesmo usuário que criou o candidato, para a mesma questão e a mesma mensagem; antes da entrega, o tutor exige igualdade entre o hash do snapshot atual e o snapshot revisado;
- se o snapshot mudar, o candidato é marcado `invalidated`, a entrega é bloqueada e a chave parcial de solicitação pendente é liberada para uma nova análise do mesmo pedido com conteúdo atualizado;
- se publicação, licença ou proveniência deixar de ser confirmável, a rechecagem encerra o card pendente sem entregar a explicação.

O endpoint do tutor usa `service_role` para consultar dados. Por isso, ele repete explicitamente o filtro de elegibilidade pública da tabela `study_questions`: licença/autorização, origem, publicação e situação de revisão. Questões importadas ainda passam pelo adaptador de proveniência oficial, comparação literal do enunciado/alternativas/gabarito, direitos e evidências da execução de publicação.

## Homologação automatizada em duas contas (ambiente local descartável)

O workflow `.github/workflows/supabase-database-tests.yml` agora inicia as duas Edge Functions no Supabase local, não vinculado a nenhum projeto hospedado, e executa `scripts/radar-ai-review-homologation.node-test.mjs`. O teste recusa qualquer URL fora de `127.0.0.1`, `localhost` ou `::1`.

O cenário cria três identidades temporárias no Auth local: um estudante solicitante, outro estudante e um administrador. Em seguida:
1. Cria uma questão sintética, publicada e elegível no banco descartável e registra uma tentativa somente para o estudante solicitante.
2. Cria uma candidata pendente para o estudante e outra candidata do próprio administrador.
3. Confirma que estudantes não abrem a fila, não leem tabelas diretamente e não registram decisões.
4. Confirma que o administrador vê o candidato do estudante, não vê o próprio candidato e não consegue revisar a própria resposta.
5. Registra duas decisões `supported` pelo endpoint administrativo real: a primeira mantém o candidato pendente; a segunda aprova.
6. Confere que os eventos guardam o identificador do administrador autenticado e que o estudante original recebe a resposta aprovada pelo endpoint real `radar-ai-tutor`.
7. Confirma que outro estudante sem tentativa própria não recebe a resposta.

O teste injeta uma chave Gemini fictícia e usa o caminho de candidata já aprovada; nenhuma chamada ao modelo é necessária. Os usuários, a questão e as candidatas são criados somente no banco descartável do CI. Não usa contas reais, projeto remoto, dados de produção ou secrets de Gemini.

Esse ensaio prova a integração local entre Auth, PostgREST, RLS, RPC e Edge Functions. Ele não substitui a homologação visual e operacional com duas contas reais em um projeto de staging separado.

## Testes

A cobertura automatizada da PR inclui:
- autorização administrativa e bloqueio de auto-revisão;
- ensaio integrado com estudante solicitante, segundo estudante e administrador em Supabase local descartável, incluindo entrega somente ao autor;
- negação a usuário não administrador e ausência de leitura/escrita direta;
- impossibilidade de marcar afirmação sem citação válida como `supported`;
- registro de `insufficient_evidence` e `needs_specialist_review` quando a citação está ausente;
- exigência de justificativa para decisões não sustentadas;
- novas versões append-only e precedência de decisão contraditória;
- aprovação somente depois que todas as afirmações forem sustentadas;
- proteção contra alteração/exclusão dos eventos e mutação do snapshot;
- interface do estudante para pendente, aprovado, rejeitado, insuficiência, revisão especializada, invalidação por mudança da fonte, troca de conta e resposta atrasada de outra questão;
- isolamento da fila administrativa por usuário e sanitização dos links de fonte.

## Limitações e critérios ainda pendentes

- A revisão humana avalia a relação entre afirmação e evidência; não existe classificador semântico automático confiável nesta implementação.
- A tela apresenta a fonte e o snapshot para conferência, mas a responsabilidade pela leitura contextual permanece com o revisor.
- CI/local Supabase não substitui um ensaio manual com duas contas distintas (estudante e administrador) no ambiente de homologação.
- Antes de qualquer publicação, o fluxo deve ser testado com uma conta estudante e uma conta administradora separadas, conferindo todos os estados e a entrega da resposta aprovada ao solicitante original.
- Nenhuma migration foi aplicada em produção e nenhuma Edge Function foi publicada como parte desta revisão.

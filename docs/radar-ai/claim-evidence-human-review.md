# Revisão humana da relação afirmação–evidência do Professor IA

## Estado atual

O endpoint `radar-ai-tutor` retorna `claimEvidenceReview` com `status=pending` e `required=true`. A validação existente confirma apenas correspondência literal da citação com o texto-fonte. Ela **não** avalia implicação semântica, não atribui decisão pedagógica e não constitui aprovação administrativa.

Até que o fluxo descrito abaixo esteja implementado e autorizado, respostas com esse contrato devem ser tratadas como material de revisão, não como conteúdo pedagogicamente aprovado. Nenhuma decisão pode ser inferida do campo `validation.passed`.

## Unidade de revisão

A unidade mínima é uma afirmação individual, vinculada a:
- identificador da resposta/candidato e identificador estável da afirmação;
- texto integral da afirmação, sem reescrita;
- cada evidência citada: `sourceId`, citação literal, URL, hash SHA-256, página e número da questão quando disponíveis;
- versão do texto-fonte e versão do contrato/validador;
- resultado estrutural separado da decisão humana.

A revisão deve preservar a redação original da afirmação, a citação e os metadados. Correções devem gerar nova versão/candidato, nunca sobrescrever silenciosamente a evidência revisada.

## Decisões humanas permitidas

Cada afirmação deve receber exatamente uma decisão explícita:
- `supported`: a evidência citada sustenta a afirmação no escopo e contexto apresentados;
- `contradicted`: a evidência contradiz a afirmação;
- `insufficient_evidence`: a evidência é irrelevante, ambígua, incompleta ou não permite concluir;
- `needs_specialist_review`: exige interpretação jurídica, normativa, técnica ou pedagógica que excede a competência declarada do revisor.

Não existe aprovação automática. Correspondência literal, score do modelo, confiança declarada ou aprovação de outras afirmações não podem preencher essa decisão.

## Procedimento do revisor

1. Abrir a fonte original e confirmar URL, hash, página e trecho. Se a fonte não puder ser acessada ou sua integridade não puder ser confirmada, usar `insufficient_evidence`.
2. Ler a afirmação completa no contexto da resposta e da questão oficial, sem se limitar à frase citada.
3. Conferir se a citação realmente implica, delimita ou contextualiza a afirmação. Uma citação verdadeira, mas sobre assunto diferente, não sustenta a afirmação.
4. Conferir qualificadores, exceções, datas, números, negações e o alcance da conclusão. Não completar lacunas com conhecimento presumido.
5. Registrar decisão e justificativa objetiva. Para `contradicted`, `insufficient_evidence` e `needs_specialist_review`, a justificativa é obrigatória.
6. Revisar todas as afirmações. Uma resposta só pode receber estado agregado `approved` quando todas as afirmações estiverem `supported`, todas as fontes estiverem íntegras e não houver pendências.

## Estados agregados

- `pending`: ainda há afirmação sem decisão humana.
- `approved`: todas as afirmações foram explicitamente marcadas `supported` por revisor autorizado.
- `rejected`: ao menos uma afirmação foi marcada `contradicted`.
- `insufficient_evidence`: ao menos uma afirmação não pôde ser sustentada.
- `specialist_review_required`: ao menos uma afirmação exige especialista.

A precedência para impedir aprovação é: `rejected`, `specialist_review_required`, `insufficient_evidence`, `pending`; somente a ausência desses estados permite `approved`. O estado agregado nunca substitui as decisões individuais.

## Requisitos de segurança para implementação

A implementação futura deve:
- exigir sessão autenticada e autorização administrativa validada no servidor; ocultar controles na interface não é controle de acesso;
- gravar revisor, instante do servidor, decisão, justificativa e versão do candidato em trilha append-only;
- impedir que o autor do candidato aprove a própria resposta, quando houver identidade do autor;
- impedir alteração ou exclusão de decisões já registradas; correções devem gerar evento de revisão posterior;
- validar no servidor que cada `sourceId` pertence ao candidato e que as citações continuam presentes na versão imutável da fonte;
- usar transação/controle de concorrência para evitar duas decisões conflitantes sobre a mesma afirmação;
- manter RLS negando leitura e escrita a estudantes e usuários anônimos; nunca confiar em `userId` enviado pelo cliente;
- não expor respostas pendentes como aprovadas nem usá-las em treinamento/exportação;
- exigir nova revisão quando afirmação, citação, fonte, hash ou versão do candidato mudar;
- registrar auditoria de acesso e decisão sem armazenar tokens, segredos ou dados pessoais desnecessários.

## Contrato de dados proposto (não é schema implantado)

Uma futura tabela de revisões deve representar, no mínimo:
- `candidate_id`, `claim_id`, `candidate_version`;
- `decision` com enum/check restrito aos quatro valores acima;
- `rationale` com limite de tamanho e obrigatoriedade condicional;
- `reviewer_id` derivado da sessão no servidor e `reviewed_at` gerado pelo banco;
- `source_snapshot_hash` e versão do validador;
- identificador do evento anterior quando uma decisão for substituída por nova revisão.

A persistência deve ser append-only e protegida por políticas RLS e função/endpoint administrativo. Não criar tabela, aplicar migration ou habilitar gravação em produção como parte desta especificação.

## Critérios de aceite

- Uma citação literal irrelevante nunca resulta em `supported` sem decisão humana.
- Uma afirmação sem evidência fica bloqueada.
- Uma única afirmação pendente impede aprovação agregada.
- Uma única afirmação contradita impede aprovação e marca a resposta como rejeitada.
- Alteração de qualquer conteúdo ou fonte invalida a revisão anterior.
- Usuário sem papel administrativo não consegue listar candidatos nem registrar decisões, mesmo chamando o endpoint diretamente.
- Tentativas concorrentes não conseguem sobrescrever decisões.
- Testes cobrem autorização, RLS, imutabilidade, concorrência, mudança de hash/versão, decisões individuais e agregação.
- O endpoint público continua fail-closed enquanto não existir fluxo administrativo completo e validado.

## Limites desta entrega

Este documento especifica o fluxo e os critérios de aceite. Não implementa tela, endpoint de decisão, tabela, migration, política RLS, aprovação automática ou alteração do comportamento público do tutor.


## Implementação inicial na PR #382

A implementação inicial foi adicionada à branch da PR, ainda sem deploy ou migration aplicada:

- `radar_ai_tutor_candidates` armazena a resposta candidata, snapshot da fonte, hash do snapshot, hash da solicitação e estado agregado.
- `radar_ai_tutor_claim_review_events` registra decisões individuais com versão crescente por afirmação.
- O RPC `review_radar_ai_tutor_claim` valida papel administrativo, impede auto-revisão, exige justificativa para decisões negativas/inconclusivas, confere novamente a correspondência literal das evidências e calcula o estado agregado.
- RLS fica habilitado sem políticas de acesso direto para `anon` ou `authenticated`; a fila é lida pela Edge Function com service role após autenticação administrativa. A decisão passa pelo RPC, que deriva o revisor de `auth.uid()`.
- Triggers impedem mutação do conteúdo/snapshot e alteração/exclusão de eventos de revisão.
- A tela administrativa `RadarAiClaimReviewAdmin` apresenta cada afirmação, citações e snapshot para revisão individual.
- O tutor retém a resposta enquanto estiver pendente. A resposta só é entregue ao mesmo usuário depois de todas as afirmações receberem decisão `supported`; estados reprovados ou inconclusivos não liberam o texto.
- Para localizar a solicitação sem persistir a pergunta do estudante, é armazenado somente SHA-256 de `questionId + mensagem`. O histórico da conversa não é persistido.
- Antes de liberar uma resposta aprovada, o tutor recalcula o hash do snapshot atual e exige igualdade com o snapshot revisado.

### Limitações que ainda exigem validação

- A migration e os testes pgTAP foram adicionados ao repositório, mas precisam ser executados no CI/local Supabase antes de qualquer aplicação.
- A Edge Function e a interface precisam passar por lint/build, testes de autorização e teste manual integrado com contas separadas (estudante, administrador e autor).
- O fluxo é uma revisão humana assistida; não existe avaliação automática de implicação semântica.
- Nenhuma migration foi aplicada em produção e nenhuma Edge Function foi publicada.

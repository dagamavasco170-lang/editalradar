# Tutor contextual — contexto baseado em questões oficiais

## Estado da implementação

A fundação determinística em `src/radar-ai/official-question-context.js` está integrada ao endpoint `supabase/functions/radar-ai-tutor/index.ts`. O endpoint autentica o estudante, exige tentativa prévia da questão, carrega a questão publicada, a revisão de importação e o gabarito, aplica o adaptador e o gate de contexto antes de enviar a evidência ao modelo. A resposta gerada passa por validação de citações antes de ser retornada. A função não publica nem altera questões e não persiste a conversa.

## Gate de entrada

Cada item só entra no contexto quando o adaptador confirma:
- `origin=exam_import`
- `published=true` e uma das duas trilhas independentes de aprovação: (a) `review_status=admin_approved`, com revisor/data registrados e conteúdo publicado idêntico ao revisado; ou (b) `review_status=auto_approved`, com execução de ingestão `publish` concluída e contrato integral de evidências automáticas validado
- importação vinculada por `published_question_id`, com `status=published`
- `rights_review_status=accepted` e base jurídica permitida
- confirmação de divulgação oficial quando `rights_basis=official_publication`
- igualdade de hash SHA-256, página, número da questão e URL entre questão e importação
- gabarito cadastrado e conteúdo compatível com as alternativas
- na trilha automática: score 100, `answerKeyType=official_final`, host/URLs/hashes correspondentes, cobertura integral e checks `completePrompt`, `optionsValid`, `answerKeyMatches`, `parserTextOnly`, `textSpacingValid` e `noVisualDependency` verdadeiros
- URL HTTPS, hash SHA-256 de 64 caracteres, página e número positivos

O gate é fail-closed: qualquer evidência ausente ou divergente rejeita o item. Aprovação automatizada (`auto_approved`) é validada exclusivamente pela trilha de evidências da execução `publish`; ela não é convertida nem tratada como aprovação administrativa (`admin_approved`).

## Contrato e limites do contexto

O contexto mantém identificador, disciplina, tópico, concurso, banca, ano, enunciado, opções, gabarito, explicação e proveniência (URL, hash, página, número). Gabaritos em letra A–F são resolvidos para o texto da opção correspondente. Item incompleto, gabarito que não corresponde às opções, IDs repetidos ou item acima do orçamento são rejeitados.

Limites: 8 itens por padrão, máximo 20, orçamento de contexto 16.000 caracteres por padrão (configurável com teto de 40.000). O retorno inclui lista de rejeições auditáveis.

## Verificação do banco conectado

Na leitura de esquema e contagens realizada em 2026-12-01:
- as tabelas `study_questions`, `study_exam_question_imports`, `study_question_answers` e `user_data` existem;
- as colunas consultadas pelo endpoint/adaptador existem nos tipos esperados;
- havia 353 questões importadas publicadas, todas vinculadas a uma importação e com linha de gabarito;
- as 353 estavam com `review_status=auto_approved`; nenhuma tinha `admin_approved`, mas todas tinham `auto_validation_score=100`, evidência automática e execução de ingestão vinculada;
- a função SQL implantada exige execução `publish`, evidência completa (enunciado, alternativas, gabarito, parser textual, espaçamento, ausência de dependência visual), gabarito final oficial, host validado, URLs e hashes coincidentes e cobertura integral;
- 236/353 registros passaram também pela conferência independente de correspondência exata entre questão publicada e manifesto de importação, e por todos os gates da função SQL;
- 117/353 foram mantidos fora do tutor: 116 não apresentavam `textSpacingValid=true` e 5 tinham divergência entre conteúdo publicado e manifesto (4 casos se sobrepõem).

Consequência: o adaptador reconhece dois caminhos distintos, sem confundi-los: aprovação humana (`admin_approved` com revisor e data) ou aprovação automática (`auto_approved` com execução concluída, score 100, evidências completas, conteúdo idêntico e proveniência íntegra). Os 117 registros que não cumprem o contrato continuam bloqueados. Nenhuma questão foi reclassificada, alterada ou republicada.

## Grounding e limitações

O prompt trata o conteúdo documental como dado não confiável (anti prompt injection), proíbe inventar gabarito/fonte/página/fundamento e exige declarar quando não há evidência suficiente. A resposta exige evidências literais verificadas por correspondência de texto. Essa correspondência literal não prova, por si só, que a fonte implique logicamente cada afirmação. Por isso, a validação estrutural **não equivale à aprovação pedagógica**: o endpoint expõe `claimEvidenceReview` com `status=pending`, `required=true` e `assessment=literal-match-only; semantic-entailment-not-evaluated`. Cada afirmação retorna seu índice, texto, citações literais verificadas e `decision=pending`. O estado não pode ser promovido automaticamente por uma correspondência literal; exige revisão humana da relação entre a afirmação e cada evidência. O endpoint continua retornando `ready-for-review`, nunca um estado de aprovação pedagógica.

## Testes

- `node --test scripts/official-question-context.node-test.mjs`
- `node --test scripts/official-question-db-adapter.node-test.mjs`
- O teste de fronteira semântica em `scripts/official-question-context.node-test.mjs` usa uma afirmação incompatível com uma citação literal existente para demonstrar que a validação textual pode passar, mas a decisão pedagógica permanece pendente.
- O contrato atual não inclui classificador de entailment nem substitui revisão humana; não há benchmark de precisão semântica concluído e nenhum score semântico é alegado.

Nenhuma publicação automática deve ser adicionada. A ativação operacional ainda depende de fluxo administrativo explícito para revisar e aprovar as questões que devam alimentar o tutor.

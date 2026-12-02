# Tutor contextual — contexto baseado em questões oficiais

## Estado da implementação

A fundação determinística em `src/radar-ai/official-question-context.js` está integrada ao endpoint `supabase/functions/radar-ai-tutor/index.ts`. O endpoint autentica o estudante, exige tentativa prévia da questão, carrega a questão publicada, a revisão de importação e o gabarito, aplica o adaptador e o gate de contexto antes de enviar a evidência ao modelo. A resposta gerada passa por validação de citações antes de ser retornada. A função não publica nem altera questões e não persiste a conversa.

## Gate de entrada

Cada item só entra no contexto quando o adaptador confirma:
- `origin=exam_import`
- `published=true` e `review_status=admin_approved`
- importação vinculada por `published_question_id`, com `status=published`
- `rights_review_status=accepted` e base jurídica permitida
- confirmação de divulgação oficial quando `rights_basis=official_publication`
- igualdade de hash SHA-256, página, número da questão e URL entre questão e importação
- gabarito cadastrado e conteúdo compatível com as alternativas
- URL HTTPS, hash SHA-256 de 64 caracteres, página e número positivos

O gate é fail-closed: qualquer evidência ausente ou divergente rejeita o item. Aprovação automatizada (`auto_approved`) não é tratada como aprovação administrativa (`admin_approved`).

## Contrato e limites do contexto

O contexto mantém identificador, disciplina, tópico, concurso, banca, ano, enunciado, opções, gabarito, explicação e proveniência (URL, hash, página, número). Gabaritos em letra A–F são resolvidos para o texto da opção correspondente. Item incompleto, gabarito que não corresponde às opções, IDs repetidos ou item acima do orçamento são rejeitados.

Limites: 8 itens por padrão, máximo 20, orçamento de contexto 16.000 caracteres por padrão (configurável com teto de 40.000). O retorno inclui lista de rejeições auditáveis.

## Verificação do banco conectado

Na leitura de esquema e contagens realizada em 2026-12-01:
- as tabelas `study_questions`, `study_exam_question_imports`, `study_question_answers` e `user_data` existem;
- as colunas consultadas pelo endpoint/adaptador existem nos tipos esperados;
- havia 353 questões importadas publicadas, todas vinculadas a uma importação e com linha de gabarito;
- as 353 estavam com `review_status=auto_approved`; nenhuma estava com `admin_approved`;
- direitos aceitos, vínculo, hash, página, número, URL e confirmação de divulgação oficial correspondiam nas 353 linhas.

Consequência: com o gate atual, nenhuma das 353 questões importadas publicadas entra no contexto do tutor. Isso é intencionalmente fail-closed até existir aprovação administrativa explícita. Não relaxar o gate apenas para aumentar cobertura.

## Grounding e limitações

O prompt trata o conteúdo documental como dado não confiável (anti prompt injection), proíbe inventar gabarito/fonte/página/fundamento e exige declarar quando não há evidência suficiente. A resposta exige evidências literais verificadas por correspondência de texto. Essa correspondência literal não prova, por si só, que a fonte implique logicamente cada afirmação.

## Testes

- `node --test scripts/official-question-context.node-test.mjs`
- `node --test scripts/official-question-db-adapter.node-test.mjs`

Nenhuma publicação automática deve ser adicionada. A ativação operacional ainda depende de fluxo administrativo explícito para revisar e aprovar as questões que devam alimentar o tutor.

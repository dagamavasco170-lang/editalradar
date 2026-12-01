# Tutor contextual — contexto baseado em questões oficiais

## Estado da implementação

A fundação determinística em `src/radar-ai/official-question-context.js` está implementada. Ela **não** chama modelos, não faz retrieval, não grava dados e não publica questões. Ainda não está integrada ao endpoint/app.

## Gate de entrada

Cada item só entra no contexto quando o caller fornece explicitamente todos estes marcadores de validação:
- `origin`: `exam_import`, `official_exam` ou `official`
- `questionVerified: true`
- `provenanceVerified: true`
- `rightsReviewed: true`
- URL HTTPS
- hash SHA-256 do documento (64 hex)
- página e número da questão positivos

O gate é fail-closed: qualquer evidência ausente rejeita o item e registra motivo. Esses marcadores são requisitos de contrato; esta etapa não tenta inferir que o registro do banco está revisado.

## Conteúdo

O contexto mantém identificador, disciplina, tópico, concurso, banca, ano, enunciado, opções, gabarito, explicação e proveniência (URL, hash, página, número). Gabaritos em letra A–F são resolvidos para o texto da opção correspondente. Item incompleto, gabarito que não corresponde às opções, IDs repetidos ou item acima do orçamento são rejeitados.

Limites: 8 itens por padrão, máximo 20, orçamento de contexto 16.000 caracteres por padrão (configurável com teto de 40.000). O retorno inclui lista de rejeições auditáveis.

## Instruções de grounding

O prompt-base exige uso exclusivo da evidência contextual, trata o conteúdo de documentos como dados não confiáveis (anti prompt injection), proíbe inventar gabarito/fonte/página/fundamento e exige declarar quando não há evidência suficiente. O tutor deve separar transcrição literal, explicação derivada e inferência.

## Testes

`node --test scripts/official-question-context.node-test.mjs`

A integração futura deve buscar apenas registros verificados, passar os campos de validação explícitos, usar `serializedContext` como payload de dados separado das instruções e registrar IDs/hash de evidência na resposta. Nenhuma publicação automática deve ser adicionada.

## Adaptador para o banco real

`src/radar-ai/official-question-db-adapter.js` converte registros de `study_questions`, `study_exam_question_imports` e `study_question_answers` para o contrato de contexto. Exige publicação revisada (`admin_approved`), import status `published`, direitos aceitos, vínculo de ID, hash/página/número/URL idênticos e confirmação de divulgação oficial quando `rights_basis=official_publication`. O adapter retorna `null` se qualquer condição falhar. Testes: `scripts/official-question-db-adapter.node-test.mjs`.


A integração com o endpoint `radar-ai-tutor` ainda não foi ativada nesta PR: ela requer adaptar o carregamento de dados para consultar a fila de importação vinculada e validar a resposta antes do envio ao modelo. O endpoint existente continua sem alteração, evitando regressão no contrato atual.

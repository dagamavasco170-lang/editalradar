# Auditoria de integridade do benchmark humano — checklist obrigatório

Este checklist acompanha a PR #398 e deve permanecer aberto até todos os cinco itens estarem concluídos. Não fazer merge enquanto o item 5 não estiver aprovado.

## Os cinco passos

- [x] **1. Validar gabarito contra alternativas.** Exportação e avaliador exigem IDs não vazios e únicos (case-insensitive), e o gabarito deve corresponder a exatamente uma alternativa existente.
- [x] **2. Vincular proveniência por hash.** O pacote inclui snapshot canônico de `source` e `question`; o avaliador recalcula SHA-256, compara com o hash registrado e rejeita snapshot divergente do contexto avaliado.
- [x] **3. Eliminar truncamento na exportação.** Leituras de importações publicadas e exemplos de treinamento usam paginação determinística até uma página incompleta/vazia. Erro ou teto de segurança interrompe a exportação; não há amostra parcial silenciosa.
- [x] **4. Recuperar imagens oficiais arquivadas.** O exportador consulta o bucket privado `official-exam-question-images` por hash do PDF e número da página, valida a existência do objeto e inclui o caminho no pacote mesmo quando `source_page_image_path` não foi preenchido. Nenhuma linha do banco é alterada.
- [x] **5. Validação completa aprovada (head `9a3c717e57bd280bb16d69a38d99626a6f8acd5b`).** Testes automatizados e build concluídos com sucesso; CodeQL aprovado em Java/Kotlin, Python, Actions e JavaScript/TypeScript; Android lint, APK debug e instalação/abertura no emulador Android 10 aprovados; replay de migrations, pgTAP e homologação de Edge Function com duas contas aprovados. Jobs opcionais de publicação/migração remota permaneceram `skipped`, conforme esperado para validação de PR; nenhuma publicação foi executada.

## Critérios de segurança

- A exportação permanece somente leitura; não publicar nem alterar questões, gabaritos ou dados de estudantes.
- Questões sem gabarito compatível, IDs duplicados, snapshot inválido ou proveniência incompleta devem ser rejeitadas.
- Imagens continuam em bucket privado e o pacote contém apenas caminhos verificados, não URLs públicas.
- O holdout continua separado de dados de treinamento.
- O merge permanece bloqueado até a etapa 5.

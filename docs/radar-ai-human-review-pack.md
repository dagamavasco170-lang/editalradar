# Curadoria do primeiro conjunto real do Professor IA

## Estado encontrado na base em 2026-12-02

Consulta somente leitura ao projeto EditalRadar encontrou 236 questões importadas e publicadas, distribuídas em quatro grupos de prova FGV. Todas as 236 tinham resposta oficial associada, hash do caderno, hash do gabarito e localizador de documento/página/número. A prova CPNU 2 tinha imagens de página arquivadas em 86/86 itens; os registros publicados de DATAPREV e TCE-PE não tinham imagem de página vinculada, portanto a conferência visual deverá abrir diretamente os PDFs oficiais.

A consulta de sobreposição encontrou 6 questões PCPR já referenciadas em exemplos Radar AI; CPNU 2 (86), DATAPREV 2026 (68) e TCE-PE 2025 (76) não tinham sobreposição com `radar_ai_training_examples`. O exportador exclui qualquer `published_question_id` já usado no treinamento e seleciona somente registros publicados, com direitos aceitos, publicação oficial confirmada, gabarito e proveniência completos.

Há 629 registros em `study_questions` com `origin=exam_import` e `review_status=manual_review`. Desses, 555 correspondem a linhas `quarantined` em `study_exam_question_imports`; outros 74 não têm linha correspondente nessa tabela de importação. Nenhum desses registros entra no pacote ou é alterado.

## Amostra piloto e limites

Com `--limit 30`, a seleção determinística distribui os casos pelos três grupos com volume suficiente: CPNU 2 (Seguridade Social), TCE-PE 2025 (Contas Públicas) e DATAPREV 2026 (Administração e Governança). Todos pertencem à banca FGV. Portanto, este piloto **não permite comparar bancas** nem estimar qualidade geral do produto. As 6 questões PCPR ficam fora por sobreposição conhecida com exemplos de treinamento; os demais grupos pequenos não entram na amostra de 30.

O campo `topic` da base contém em muitos registros apenas `Provas anteriores`; não deve ser tratado como classificação temática confiável. O revisor especialista deve validar ou corrigir a classificação a partir do conteúdo oficial, sem modificar a transcrição.

## Exportador

`npm run export:radar-ai-human-review-pack -- --limit 30` gera um pacote local em `.cache/radar-ai-human-review-pack.json`.

- Consulta apenas `study_exam_question_imports` e `radar_ai_training_examples`.
- Não grava no Supabase, não publica itens e não altera transcrições.
- Exige `status=published`, `rights_review_status=accepted`, `rights_basis=official_publication` e `official_release_verified=true`.
- Exige URL HTTPS, hash SHA-256 do caderno e do gabarito definitivo, página, número original, enunciado, alternativas e resposta oficial.
- Exclui questões já usadas em qualquer exemplo de treinamento.
- Seleciona deterministicamente e distribui a amostra entre provas, com seed versionada.
- Preserva literalmente enunciado e alternativas do registro oficial; não corrige OCR nem normaliza pontuação.
- Mantém o pacote no diretório local ignorado `.cache/`, com permissões restritas.
- Marca todos os casos como `test`, nunca `train`, e deixa revisões vazias.
- A credencial privilegiada do Supabase permanece somente no ambiente local. A proteção HTTP permite `GET/HEAD` somente nas duas tabelas autorizadas e `POST` exclusivamente no endpoint de listagem do bucket privado `official-exam-question-images`; todas as demais rotas e métodos são bloqueados.

## Fluxo de avaliação

1. Revisar a transcrição visualmente contra o PDF oficial, sem editar o texto do pacote. Divergências retornam à quarentena do banco, fora do benchmark.
2. Gerar uma resposta do Professor IA para cada questão, sem incluir `goldAnswerKey` no prompt. Guardar versão do modelo, prompt, fontes recuperadas, resposta exata e hashes no snapshot de avaliação.
3. Um especialista no assunto compara enunciado, comandos, alternativas, ordem, pontuação, acentuação e elementos visuais com o PDF oficial e marca `transcriptionFaithful`; também verifica gabarito, fidelidade da explicação e classificação.
4. Um revisor pedagógico independente verifica fidelidade da explicação e qualidade da análise dos distratores.
5. Cada revisor registra o hash da resposta exata que avaliou. O benchmark também calcula o hash do objeto da resposta e rejeita alterações posteriores. A fidelidade da explicação só passa com concordância dos dois revisores.
6. Só após as revisões serem efetivamente realizadas o pacote pode ser convertido para o contrato `runHumanReviewedTutorBenchmark`.

Os campos `reviewerId`, `reviewedAt`, `reviewedResponseSha256`, avaliações e resposta do tutor começam vazios. A transcrição só passa no benchmark quando o especialista registra `transcriptionFaithful=true`. O exportador não inventa respostas, revisores nem aprova conteúdo. Não divulgar taxa de qualidade até haver respostas reais do modelo e avaliações humanas completas.

## Separação de treinamento e teste

O pacote é exclusivamente holdout de avaliação. Não importar estes casos para `radar_ai_training_examples`, SFT, DPO ou ajuste de pesos. A consulta de exclusão por `source_question_id` evita sobreposição conhecida com exemplos já cadastrados; o seed e o arquivo exportado devem ser preservados para reproduzir o mesmo conjunto.

## Geração cega de respostas

O gerador `npm run generate:radar-ai-blind-benchmark -- --limit 30` cria respostas de benchmark em fluxo separado da Edge Function de produção. Ele envia ao Gemini somente enunciado e alternativas, sem gabarito, justificativa, URL, metadados de classificação ou dados de estudante. Usa o identificador de modelo `gemini-3.1-flash-lite`, atualmente configurado também na Edge Function, mas não executa o pipeline de produção nem afirma equivalência entre os dois fluxos.

Configure `GEMINI_API_KEY` somente no ambiente local. A saída é gravada em `.cache/radar-ai-blind-responses.json`, sem sobrescrita. Cada registro inclui versão do prompt, timestamp, hash do snapshot da questão e hash da resposta. Nenhum dado é gravado no Supabase. O gerador interrompe no primeiro erro e não grava pacote parcial.

A resposta cega deve ser congelada antes de o especialista consultar o gabarito. O revisor pedagógico não deve receber a folha de gabarito. A geração não representa avaliação humana e não autoriza divulgar métricas de qualidade. Consulte [o protocolo específico](./radar-ai-blind-benchmark.md).

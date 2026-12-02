# Curadoria do primeiro conjunto real do Professor IA

## Estado encontrado na base em 2026-12-02

Consulta somente leitura ao projeto EditalRadar encontrou 236 questões importadas e publicadas, distribuídas em quatro provas FGV. Todas as 236 tinham gabarito associado e localizador de documento/página/número. A prova CPNU 2 tinha imagens de página arquivadas em 86/86 itens; as demais fontes publicadas não tinham imagem de página vinculada no registro publicado.

A consulta de sobreposição encontrou 6 questões PCPR já referenciadas em exemplos Radar AI; CPNU 2 (86), DATAPREV 2026 (68) e TCE-PE 2025 (76) não tinham sobreposição com `radar_ai_training_examples`. Por isso, o exportador exclui qualquer `published_question_id` já usado no treinamento e seleciona somente registros publicados, com direitos aceitos, publicação oficial confirmada, gabarito e proveniência completos.

Há também 629 registros de questões importadas ainda não publicadas/sem liberação de direitos no catálogo de questões. Eles não são candidatos a este benchmark e não são alterados.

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

## Fluxo de avaliação

1. Revisar a transcrição visualmente contra o PDF oficial, sem editar o texto do pacote. Divergências retornam à quarentena do banco, fora do benchmark.
2. Gerar uma resposta do Professor IA para cada questão, guardando versão do modelo, prompt, fontes recuperadas e resposta exata no snapshot de avaliação.
3. Um especialista no assunto verifica o gabarito, a fidelidade da explicação e a classificação contra a fonte oficial.
4. Um revisor pedagógico independente verifica fidelidade da explicação e qualidade da análise dos distratores.
5. A fidelidade da explicação só passa com concordância dos dois revisores.
6. Só após as revisões serem efetivamente realizadas o pacote pode ser convertido para o contrato `runHumanReviewedTutorBenchmark`.

Os campos `reviewerId`, `reviewedAt` e as avaliações começam vazios. O exportador não inventa revisores nem aprova conteúdo. Não divulgar taxa de qualidade até haver respostas reais do modelo e avaliações humanas completas.

## Separação de treinamento e teste

O pacote é exclusivamente holdout de avaliação. Não importar estes casos para `radar_ai_training_examples`, SFT, DPO ou ajuste de pesos. A consulta de exclusão por `source_question_id` evita sobreposição conhecida com exemplos já cadastrados; o seed e o arquivo exportado devem ser preservados para reproduzir o mesmo conjunto.

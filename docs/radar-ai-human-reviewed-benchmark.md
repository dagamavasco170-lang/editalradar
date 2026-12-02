# Benchmark pedagógico revisado por humanos

## Objetivo

O benchmark determinístico existente em `tutor-benchmark.js` continua medindo rastreabilidade literal de evidências e completude estrutural. Ele não deve ser apresentado como medição de precisão factual ou eficácia pedagógica.

Este segundo contrato mede casos adjudicados por revisores, mantendo a avaliação separada da execução do modelo.

## Requisitos para um caso pontuável

Cada caso precisa conter:

- **Origem:** confirmação de PDF oficial, URL HTTPS, SHA-256 do documento, página e número da questão.
- **Revisão de conteúdo:** um revisor com papel `subject-matter-expert`.
- **Revisão pedagógica:** outro revisor, independente, com papel `pedagogical-reviewer`.
- **Data:** timestamp válido para cada revisão.
- **Avaliação humana:** quatro decisões booleanas, sem valores ausentes:
  - `answerKeyCorrect`: o gabarito avaliado está correto perante a fonte oficial;
  - `explanationFaithful`: a explicação está fiel à fonte e não acrescenta afirmações sem fundamento;
  - `distractorsValid`: a análise dos distratores é correta e pedagogicamente útil;
  - `classificationCorrect`: disciplina, assunto, dificuldade e banca estão classificados corretamente.

Casos sem todos os metadados ou revisões independentes são excluídos e listados em `rejectedCases`; nunca entram no denominador como aprovação.

## Métricas

`runHumanReviewedTutorBenchmark` retorna:

- quantidade de casos pontuáveis, aprovados, reprovados e excluídos;
- taxa geral de aprovação;
- taxa por critério de qualidade;
- estratificação por disciplina, assunto, dificuldade e banca;
- proveniência resumida de cada caso e motivos de exclusão.

Um caso só é aprovado se os quatro critérios humanos forem verdadeiros.

## Regras de integridade

- Não criar gabaritos, transcrições ou justificativas por inferência para preencher lacunas.
- A redação do enunciado e das alternativas deve continuar fiel ao PDF oficial, com página e hash rastreáveis.
- A correção do gabarito deve ser conferida contra o gabarito oficial aplicável à versão/caderno da prova.
- Divergências, recursos e anulações devem permanecer identificados; não converter automaticamente um gabarito provisório em definitivo.
- Os revisores devem ser pessoas distintas. Os IDs e papéis são atestações registradas; o avaliador não verifica identidade ou qualificação externa.
- Fixtures sintéticas de teste não são evidência de desempenho e não devem ser incluídas em relatórios de qualidade do produto.

## Limitações e estado inicial

O avaliador não chama um modelo nem autentica os revisores. Ele calcula métricas sobre avaliações humanas fornecidas. A amostra só permite conclusões sobre os casos incluídos; representatividade depende de um plano de amostragem documentado e de cobertura suficiente.

Esta implementação cria o contrato e os testes com dados sintéticos `example.invalid`. **Não inclui casos reais revisados, não mede a precisão atual do Professor IA e não altera o fluxo de produção.** O próximo trabalho de dados é selecionar questões oficiais já preservadas com proveniência completa e obter as duas revisões independentes antes de divulgar qualquer taxa real.

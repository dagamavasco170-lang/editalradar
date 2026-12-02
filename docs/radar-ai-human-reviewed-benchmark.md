# Benchmark pedagógico revisado por humanos

## Objetivo

O benchmark determinístico existente em `tutor-benchmark.js` continua medindo rastreabilidade literal de evidências e completude estrutural. Ele não deve ser apresentado como medição de precisão factual ou eficácia pedagógica.

Este segundo contrato mede respostas reais do Professor IA adjudicadas por revisores, mantendo a avaliação separada da execução do modelo.

## Requisitos para um caso pontuável

Cada caso precisa conter:

- **Origem:** PDF oficial e gabarito oficial, URLs HTTPS, hashes SHA-256 de ambos os documentos, página e número original da questão.
- **Direitos:** base `official_publication`, revisão de direitos `accepted` e publicação oficial verificada.
- **Questão:** enunciado e alternativas preservados literalmente, sem paráfrase ou normalização.
- **Resposta real do tutor:** texto não vazio, modelo, versão do prompt, data de geração, hash da resposta e hash do snapshot de fontes.
- **Revisão de conteúdo:** um revisor com papel `subject-matter-expert`, responsável por conferir a transcrição visual contra o PDF, o gabarito, a fidelidade da explicação e a classificação.
- **Revisão pedagógica:** outro revisor, independente, responsável pela fidelidade da explicação e validade pedagógica dos distratores.
- **Vínculo da revisão:** cada revisor registra o SHA-256 exato da resposta que avaliou; ambos devem apontar para o mesmo hash imutável.
- **Data:** timestamp válido para cada revisão.
- **Avaliação humana:** cinco decisões booleanas, registradas dentro da revisão responsável:
  - `transcriptionFaithful`: enunciado, comandos, alternativas, ordem, pontuação, acentuação e elementos visuais conferem com a página oficial, sem paráfrase ou normalização (especialista no assunto);
  - `answerKeyCorrect`: o gabarito avaliado está correto perante a fonte oficial (especialista no assunto);
  - `explanationFaithful`: a explicação está fiel à fonte e não acrescenta afirmações sem fundamento (aprovação independente dos dois revisores);
  - `distractorsValid`: a análise dos distratores é correta e pedagogicamente útil (revisor pedagógico);
  - `classificationCorrect`: disciplina, assunto, dificuldade e banca estão classificados corretamente (especialista no assunto).

Casos sem resposta real do tutor, proveniência, revisões independentes ou hash de resposta correspondente são excluídos e listados em `rejectedCases`; nunca entram no denominador como aprovação. A explicação só recebe aprovação quando ambos os revisores concordam.

## Métricas

`runHumanReviewedTutorBenchmark` retorna:

- quantidade de casos pontuáveis, aprovados, reprovados e excluídos;
- taxa geral de aprovação;
- taxa por critério de qualidade;
- estratificação por disciplina, assunto, dificuldade e banca;
- proveniência do PDF/gabarito e versão do modelo/prompt por caso;
- IDs dos revisores e hash da resposta avaliada, além dos motivos de exclusão.

Um caso só é aprovado se os cinco critérios humanos forem verdadeiros.

## Regras de integridade

- Não criar gabaritos, transcrições ou justificativas por inferência para preencher lacunas.
- A redação do enunciado e das alternativas deve continuar fiel ao PDF oficial, com página e hash rastreáveis; `transcriptionFaithful` deve ser conferido visualmente e não apenas pelo OCR ou pelo registro do banco.
- A correção do gabarito deve ser conferida contra o gabarito oficial aplicável à versão/caderno da prova.
- Divergências, recursos e anulações devem permanecer identificados; não converter automaticamente um gabarito provisório em definitivo.
- Os revisores devem ser pessoas distintas. Os IDs e papéis são atestações registradas; o avaliador não verifica identidade ou qualificação externa.
- A revisão deve se referir ao hash da resposta efetivamente avaliada. Uma nova resposta do modelo exige nova revisão.
- Fixtures sintéticas de teste não são evidência de desempenho e não devem ser incluídas em relatórios de qualidade do produto.

## Limitações e estado inicial

O avaliador não chama um modelo nem autentica os revisores. Ele valida os hashes declarados e calcula métricas sobre avaliações humanas fornecidas; não calcula nem autentica externamente a identidade dos revisores. A amostra só permite conclusões sobre os casos incluídos; representatividade depende de um plano de amostragem documentado e de cobertura suficiente.

A implementação cria o contrato e os testes com dados sintéticos `example.invalid`. O pacote de curadoria real contém questões oficiais elegíveis, mas começa sem respostas do tutor e sem decisões humanas. **Ainda não mede a precisão atual do Professor IA e não altera o fluxo de produção.** Não divulgar taxa real antes de gerar respostas versionadas e concluir as duas revisões independentes.

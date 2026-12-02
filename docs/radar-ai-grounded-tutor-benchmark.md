# Professor IA — evidência rastreável e benchmark pedagógico

## Contrato de resposta auditável

A avaliação determinística do tutor usa um contrato complementar ao formato legado:

- `text`: resposta apresentada ao candidato.
- `claims`: afirmações factuais individualizadas; cada afirmação deve conter `evidence`.
- `evidence`: pares `sourceId` + `quote`; a citação deve existir literalmente no texto de um trecho recuperado.
- `references`: referências com URL correspondente às fontes recuperadas.
- `pedagogy.steps`: pelo menos duas etapas de explicação.
- `pedagogy.alternatives`: análise de pelo menos duas alternativas/distratores.
- `pedagogy.takeaway`: síntese didática.
- `pedagogy.nextStep`: ação de estudo recomendada.

A ausência de evidência, citações não rastreáveis, afirmações sem evidência e explicações pedagogicamente incompletas são sinalizadas como bloqueios pelo avaliador.

## Benchmark determinístico e estratificação

`runTutorBenchmark` executa fixtures revisadas e mede:
- taxa de casos cujo resultado observado corresponde à expectativa da fixture;
- bloqueio de citações fabricadas ou não rastreáveis;
- presença de referências correspondentes às fontes recuperadas;
- completude estrutural da explicação pedagógica;
- resultados agregados por disciplina, assunto, dificuldade e banca.

Cada fixture pode informar metadados em `metadata`: `discipline`, `topic`, `difficulty` e `examBoard`. Dimensões ausentes recebem o rótulo `Não classificada`. Os grupos são ordenados de forma determinística e apresentam quantidade de casos, aprovados, falhos e taxa de correspondência com o resultado esperado.

**Interpretação:** a taxa mede conformidade do contrato determinístico com as expectativas codificadas nas fixtures. Ela não mede precisão do modelo. Os recortes por dimensão descrevem somente a amostra fornecida; não devem ser tratados como estimativas representativas sem dataset curado, amostragem documentada e cobertura suficiente.

## Limitações e validação humana

O benchmark não chama modelo, não mede acurácia factual, não verifica entailment semântico, não mede eficácia de ensino nem ganho de aprendizagem. Correspondência literal de trecho comprova rastreabilidade, não que a fonte implique logicamente a afirmação.

A próxima etapa de avaliação substantiva exige conjunto de questões e gabaritos oficiais com proveniência e permissões verificadas, revisão por especialistas, rubrica de correção, divisão documentada entre desenvolvimento e teste e avaliação cega das explicações. Reportar resultados por disciplina, assunto, dificuldade e banca somente quando houver volume adequado; amostras pequenas devem ser identificadas explicitamente.

## Benchmark adjudicado por revisores

O contrato complementar `runHumanReviewedTutorBenchmark` e seus requisitos de proveniência, revisão independente e métricas por critério estão documentados em [Benchmark pedagógico revisado por humanos](./radar-ai-human-reviewed-benchmark.md). Ele não substitui o benchmark estrutural nem transforma fixtures sintéticas em evidência de precisão real.

## Compatibilidade e ativação

As funções existentes `evaluateAnswer` e `evaluateQuestion` permanecem compatíveis. O contrato é provider-neutral; a integração no adaptador de modelo e na interface do Professor IA deve ocorrer quando esse adaptador estiver definido, sem alegar que esta mudança ativa geração por IA em produção.

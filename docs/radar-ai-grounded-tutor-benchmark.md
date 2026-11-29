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

## Benchmark determinístico

`runTutorBenchmark` executa fixtures revisadas e mede:
- taxa de casos que respeitam o contrato esperado;
- bloqueio de citações fabricadas ou não rastreáveis;
- presença de fontes correspondentes;
- completude estrutural da explicação pedagógica.

O benchmark não chama modelo, não mede acurácia factual, não verifica entailment semântico e não mede ganho de aprendizagem. A correspondência literal de trecho comprova rastreabilidade, não que a fonte implique logicamente a afirmação. Para medir qualidade pedagógica e correção jurídica, ainda é necessária revisão humana por especialistas e um conjunto de questões/gabaritos oficiais revisados.

## Compatibilidade e ativação

As funções existentes `evaluateAnswer` e `evaluateQuestion` permanecem compatíveis. O novo contrato é uma camada adicional provider-neutral; a integração no adaptador de modelo e na interface do Professor IA deve ocorrer quando esse adaptador estiver definido, sem alegar que esta PR ativa geração por IA em produção.

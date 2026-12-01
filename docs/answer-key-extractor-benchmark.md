# Benchmark de extratores de gabaritos oficiais

## Objetivo

Comparar motores de extração no mesmo gabarito oficial, nas mesmas páginas, sem misturar reconhecimento de questões com leitura de respostas. O primeiro conjunto é o gabarito definitivo DATAPREV/FGV de 21 páginas.

Páginas padrão:
- Problemáticas no OCR anterior: 1, 2, 3, 4, 5, 6, 10 e 17.
- Controles que o fallback OCR recuperou: 11, 14 e 21.

A página 14 também pode ser incluída no conjunto de controle. O parâmetro `--pages` permite ampliar a amostra.

## Motores avaliados

| Motor | Modo | Observação |
|---|---|---|
| Tesseract (referência) | OCR em português a 360 DPI em tons de cinza, PSM 3/6/11 | Registra confiança média e páginas abaixo de 92%; não é uma medição de acerto do gabarito |
| Camelot + pdfplumber | Texto nativo e geometria de células | Rota estruturada já integrada como candidata à revisão |
| Docling | Reconstrução documental e tabelas | Pode baixar pesos de layout do Hugging Face |
| PaddleOCR PP-StructureV3 | OCR, layout e tabelas | CPU no workflow padrão |
| OpenDataLoader PDF | Java local; híbrido opcional com Docling | Híbrido somente quando `OPEN_DATA_LOADER_HYBRID_URL` é configurada |
| Surya 2.5 | OCR, layout e tabelas HTML | Requer backend de inferência local ou `SURYA_INFERENCE_URL` |
| LightOnOCR-3 | OCR e grounding com caixas | Requer servidor vLLM OpenAI-compatible em `LIGHTONOCR_BASE_URL` |

## Execução

O workflow `.github/workflows/benchmark-official-answer-key-extractors.yml` é manual. Em GitHub Actions, selecione um motor ou `all` e mantenha o mesmo intervalo de páginas para comparações.

Execução local:

```bash
python -m pip install -r scripts/requirements-pdf-structure.txt
python scripts/answer_key_extractor_benchmark.py \
  --engine camelot \
  --url "https://conhecimento.fgv.br/sites/default/files/concursos/18.11-gabarito-definitivo_ajustado.pdf" \
  --pages "1-6,10,11,14,17,21" \
  --output .cache/answer-key-benchmark/report.json
```

Para OpenDataLoader, instale `opendataloader-pdf==2.5.24` e Java 17. Para Surya, instale `surya-ocr==0.24.0` e configure um backend de inferência. Para LightOnOCR-3, configure `LIGHTONOCR_BASE_URL`, `LIGHTONOCR_MODEL` e, se necessário, `LIGHTONOCR_API_KEY`. O endpoint LightOn é opcional; sem ele, o relatório registra o motor como indisponível.

## Segurança, fidelidade e limites

- O download aceita apenas HTTPS em `*.fgv.br`, valida redirecionamentos, assinatura PDF e limite de tamanho.
- O benchmark armazena SHA-256, páginas, textos, blocos, tabelas, coordenadas, tempos e falhas por motor.
- Nenhuma ferramenta completa respostas por contexto ou enunciado.
- Saídas de IA, OCR e parser são evidências candidatas, nunca prova autônoma de fidelidade.
- O relatório sempre define `publication.allowed=false`.
- Nenhuma saída deste benchmark é enviada ao banco nem habilita publicação automática.
- A rota OCR continua exigindo confiança mínima de 92%. A extração nativa/tabular permanece distinta e exige revisão visual humana.
- APIs e servidores externos só são utilizados quando um endpoint é configurado explicitamente.
- OXR não foi incluído nesta execução automática por exigir avaliação jurídica da licença adicional do modelo.


## Primeira execução exploratória — DATAPREV/FGV

Execução GitHub Actions: [run 46562800816](https://github.com/dagamavasco170-lang/editalradar/actions/runs/46562800816). PDF oficial de 21 páginas, SHA-256 `b9b3cf247dcaab818057d2b80fb5c802acedb9ebd31397cb96cacd87a9eb7bb6`. Foram processadas as páginas 1–6, 10, 11, 14, 17 e 21.

A primeira leitura bruta encontrou 32 tabelas e 2.130 pares candidatos. Esse total bruto não deve ser interpretado como 2.130 respostas independentes: Camelot `stream` gerou 11 tabelas parciais sem cabeçalho, cada uma cobrindo somente as questões 1–60 de uma grade já reconhecida pelo `lattice`.

Aplicando a associação obrigatória ao cabeçalho oficial de cargo/caderno:
- 21 seções completas nas páginas selecionadas;
- 70 questões mapeadas em cada seção;
- 1.470 pares número→resposta ancorados;
- zero questão duplicada e zero conflito nas 21 seções;
- 11 detecções parciais sem cabeçalho, totalizando 660 pares brutos, mantidas como diagnóstico e excluídas do total ancorado.

As 21 seções correspondem às grades visíveis nas 11 páginas. Foi feita uma conferência visual amostral no PDF oficial de todas as páginas selecionadas, comparando o cabeçalho e a primeira sequência de 20 respostas de cada seção; também foram conferidos símbolos de anulação visíveis em páginas de controle. O asterisco original permanece como `*` na evidência e só recebe a interpretação semântica `ANULADA` em campo separado. Essa checagem amostral **não substitui a revisão visual de todas as 1.470 células** e não autoriza publicação.

A versão seguinte do relatório separa explicitamente pares ancorados por cargo/caderno e pares brutos detectados em tabela. Essa distinção evita contar uma segunda detecção parcial como uma seção de gabarito independente.


## OpenDataLoader — ajuste do adaptador por formato real

A primeira execução do OpenDataLoader local terminou sem erro, com 19 tabelas detectadas em 11 páginas, mas zero pares candidatos. A inspeção do JSON bruto mostrou que as células desse gabarito armazenam número e resposta juntos, separados por quebra de linha (por exemplo, `1\\nB`), em vez de uma linha de números seguida por uma linha de respostas.

O adaptador foi ajustado para reconhecer **somente** esse padrão explícito:
- separa número e token literal da mesma célula;
- mantém o token original `*` e sua interpretação `ANULADA` em campos distintos;
- conserva o bounding box individual da célula e o bounding box da tabela;
- associa a tabela ao cabeçalho de cargo/caderno imediatamente anterior;
- só conta uma seção como ancorada quando a sequência é exatamente 1–70, sem duplicidades ou conflitos.

O JSON bruto do OpenDataLoader continua arquivado como artefato do workflow; a saída normalizada é usada apenas para avaliação e permanece sujeita à conferência visual humana. O ajuste não autoriza publicação.


## Comparativo executado em 1º de dezembro de 2026

PDF oficial DATAPREV/FGV, SHA-256 `b9b3cf247dcaab818057d2b80fb5c802acedb9ebd31397cb96cacd87a9eb7bb6`; páginas 1–6, 10, 11, 14, 17 e 21. Os números medem a saída estruturada do parser, não acurácia de resposta.

| Motor | Tempo | Tabelas | Pares brutos | Seções completas ancoradas | Pares ancorados | Resultado |
|---|---:|---:|---:|---:|---:|---|
| Camelot + pdfplumber | 25,581 s | 32 | 2.130 | 21 | 1.470 | Melhor resultado estrutural; 11 tabelas `stream` parciais excluídas por ausência/duplicidade de cabeçalho |
| OpenDataLoader local | 7,318 s | 19 | 1.330 | 19 | 1.330 | Fallback de títulos com texto nativo 1:1 recuperou as quatro associações sem cabeçalho; duas tabelas não foram detectadas pelo motor |
| PaddleOCR PP-StructureV3 | 154,369 s | 11 | 696 | 0 | 0 | Medição anterior à última correção de cabeçalhos; nova execução do run 40 em andamento |
| Docling | 244,043 s | 21 | 650 | 0 | 0 | Medição anterior à última correção de cabeçalhos; nova execução do run 40 em andamento |
| Tesseract 360 DPI grayscale | 64,977 s | 0 | 0 | 0 | 0 | 2.672 palavras, confiança média 91,29, 10 páginas abaixo de 92%; nenhum par completo número→resposta |

Fontes dos resultados: [primeira matriz completa, run 46565744368](https://github.com/dagamavasco170-lang/editalradar/actions/runs/46565744368) e [matriz com o fallback nativo atualizado, run 46566999908](https://github.com/dagamavasco170-lang/editalradar/actions/runs/46566999908). Artefatos e JSON bruto são armazenados por motor. No momento desta atualização, os jobs finais de PaddleOCR e Docling do run 40 ainda estavam executando; os valores assinalados como medição anterior não representam a correção de cabeçalho mais recente.

### Interpretação e limites

- Camelot foi o único motor com cobertura estrutural completa das 21 seções nas páginas selecionadas. Isso não prova que as 1.470 letras foram visualmente conferidas; apenas cabeçalhos e amostras iniciais foram revisados.
- OpenDataLoader separa explicitamente número e resposta da mesma célula e preserva o bounding box original. Com o fallback de título nativo, 19 das 19 tabelas detectadas passaram pela cobertura; duas das 21 tabelas visíveis não foram detectadas pelo motor.
- PaddleOCR omitiu colunas/faixas em diversas páginas. Não serão preenchidas as questões ausentes a partir da sequência, do enunciado ou de outro caderno.
- Docling produziu células com textos mesclados (por exemplo, números `57 58` na mesma célula) e linhas iniciais sem numeração. Não serão reconstruídas por contexto.
- A confiança média do Tesseract considera somente palavras reconhecidas; não penaliza omissões, portanto não mede acurácia nem substitui o gate de confiança por página.
- A comparação visual célula a célula das 1.470 respostas ainda está pendente. Nenhum dos resultados autoriza publicação automática.

## Como interpretar os resultados

O relatório mede páginas, blocos, tabelas, pares candidatos número→resposta, caracteres, tempo e, para Tesseract, confiança média e quantidade de páginas abaixo de 92%. Esses indicadores medem cobertura e estrutura, não a taxa de acerto de alternativas. O Tesseract do benchmark usa uma referência reproduzível em 360 DPI grayscale com PSM 3/6/11; ela não deve ser confundida com uma repetição byte a byte de todas as etapas de pré-processamento do worker de produção. Para comparar acurácia, o revisor precisa confrontar cada número e token da célula com a página oficial e registrar uma transcrição de referência conferida visualmente.

A melhor ferramenta será escolhida por correspondência exata questão-resposta, cargo/caderno, preservação de anulações e rastreabilidade das coordenadas — não apenas por quantidade de texto extraído ou confiança declarada pelo modelo.


## Verificação integral de células — PDF DATAPREV/FGV

PDF oficial: `18.11-gabarito-definitivo_ajustado.pdf`  
SHA-256: `b9b3cf247dcaab818057d2b80fb5c802acedb9ebd31397cb96cacd87a9eb7bb6`

A auditoria independente com PyMuPDF conferiu as 41 seções completas presentes nas 21 páginas do documento, com 70 questões por seção:

- 41/41 seções com sequência integral 1–70, sem duplicidades ou conflitos;
- 2.870/2.870 números das questões encontrados dentro das respectivas caixas de célula;
- 2.870/2.870 tokens de resposta encontrados dentro das respectivas caixas de célula;
- 5.740 verificações de posição de texto, sem divergência;
- 30 tokens literais `*` preservados e normalizados separadamente para `ANULADA`;
- nenhum preenchimento por contexto, OCR ou inferência.

O PDF foi renderizado e as 21 páginas foram inspecionadas visualmente. A conferência geométrica usa as caixas do Camelot, converte as coordenadas PDF bottom-left para a origem top-left do PyMuPDF e verifica os centros das palavras do texto nativo dentro da célula de número e da célula de resposta. O verificador independente está em `scripts/verify_answer_key_geometry.py`; o workflow de PR instala `pymupdf==1.26.7`, executa seus testes e armazena JSON/Markdown de auditoria junto ao artefato do benchmark Camelot.

**Limite:** essa verificação confirma correspondência espacial entre o texto extraído e o texto nativo do PDF, com inspeção visual das páginas. Não é uma atestação humana por alternativa nem autoriza publicação automática. O relatório continua com `publication.allowed=false` e `requiresHumanReview=true`.

## Motores experimentais — estado da última matriz

Na execução do workflow `46567502795`:
- Camelot: 21 seções completas / 1.470 pares nas 11 páginas selecionadas; a auditoria integral acima conferiu as 41 seções / 2.870 pares em todo o PDF.
- OpenDataLoader: 19 tabelas detectadas / 19 seções ancoradas / 1.330 pares em 11 páginas; duas das 21 tabelas visíveis não foram detectadas.
- Tesseract: 2.672 palavras; confiança média de 91,29 nas palavras reconhecidas; 10 páginas abaixo de 92%; nenhum par número→resposta completo.
- PaddleOCR PP-StructureV3: execução do adaptador terminou com erro `AttributeError: 'int' object has no attribute 'get'`; resultado não é uma medição válida de cobertura.
- Docling: execução do adaptador terminou com o mesmo erro `AttributeError: 'int' object has no attribute 'get'`; resultado não é uma medição válida de cobertura.

PaddleOCR e Docling ficam **bloqueados como motores experimentais** até correção e nova execução. A rota candidata à produção permanece Camelot + pdfplumber, com revisão humana e todos os gates existentes.

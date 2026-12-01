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

## Como interpretar os resultados

O relatório mede páginas, blocos, tabelas, pares candidatos número→resposta, caracteres, tempo e, para Tesseract, confiança média e quantidade de páginas abaixo de 92%. Esses indicadores medem cobertura e estrutura, não a taxa de acerto de alternativas. O Tesseract do benchmark usa uma referência reproduzível em 360 DPI grayscale com PSM 3/6/11; ela não deve ser confundida com uma repetição byte a byte de todas as etapas de pré-processamento do worker de produção. Para comparar acurácia, o revisor precisa confrontar cada número e token da célula com a página oficial e registrar uma transcrição de referência conferida visualmente.

A melhor ferramenta será escolhida por correspondência exata questão-resposta, cargo/caderno, preservação de anulações e rastreabilidade das coordenadas — não apenas por quantidade de texto extraído ou confiança declarada pelo modelo.

# Fingerprint descritivo de bancas (v0)

O módulo `src/radar-ai/exam-board-style-fingerprint.js` resume sinais textuais por banca com base **somente no corpus recebido**.

## Métricas
- Tamanho da amostra e faixa de confiança descritiva (low: <10; moderate: 10–29; higher: 30+). Esses rótulos indicam volume, não validade estatística.
- Comprimento médio/mínimo/máximo de enunciados.
- Média e faixa de quantidade de alternativas.
- Frequência e proporção de sinais: comandos negativos, citações normativas, casos contextualizados, assertivas e perguntas conceituais diretas.

## Limites
Os sinais são heurísticos, sobrepostos e podem errar. Não medem dificuldade, intenção da banca nem probabilidade de cobrança futura. Os denominadores são as questões válidas do conjunto por banca. Registros inválidos são explicitamente retornados para inspeção. Não ingere dados, não altera banco, não faz inferência generativa e não corrige questões.

## Próximos passos
Validar os sinais contra corpus representativo, adicionar rótulos revisados por humanos e métricas de precisão/recall antes de usar esses perfis para recomendações do professor ou previsão.

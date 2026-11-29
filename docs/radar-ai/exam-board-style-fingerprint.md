# Fingerprint descritivo de bancas (v0)

O módulo \`src/radar-ai/exam-board-style-fingerprint.js\` resume sinais textuais por banca com base **somente no corpus recebido**.

## Métricas
- Volume da amostra (\`sampleBand\`: small <10; medium 10–29; large 30+). É uma faixa de tamanho, não confiança estatística.
- Comprimento médio/mínimo/máximo de enunciados.
- Média e faixa de quantidade de alternativas.
- Frequência e proporção de sinais: comandos negativos, citações normativas, casos contextualizados, assertivas e perguntas conceituais diretas.

## Limites
Os sinais são heurísticos, sobrepostos e podem errar. Não medem dificuldade, intenção da banca nem probabilidade de cobrança futura. Os denominadores são as questões válidas do conjunto por banca. Registros inválidos e IDs duplicados são explicitamente rejeitados para inspeção. Não ingere dados, não altera banco, não faz inferência generativa e não corrige questões.

## Próximos passos
Validar os sinais contra corpus representativo, adicionar rótulos revisados por humanos e métricas de precisão/recall antes de usar esses perfis para recomendações do professor ou previsão.

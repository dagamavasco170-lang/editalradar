# Triagem de recuperação de questões

A função `buildQuestionRecoveryCandidates` transforma diagnósticos do parser em uma lista limitada e determinística para revisão administrativa.

## Sinais priorizados

- Enunciado curto, alternativas inválidas/duplicadas, sequência incorreta ou espaçamento suspeito: revisão de recuperação de texto.
- Referência a figura, imagem, gráfico, tabela, mapa, charge, tirinha, esquema, diagrama ou fotografia: revisão visual obrigatória.
- A lista é deduplicada e limitada (padrão 100, teto 300).

## Limites

Esta camada apenas organiza casos para revisão; não recupera texto por conta própria, não altera enunciados/gabaritos, não cria conteúdo inferido e não publica automaticamente. A recuperação efetiva deve usar o PDF oficial e OCR existente, comparando estrutura e confiança antes de substituir qualquer extração.

# P1 — Quality gates para ingestão de provas

## O que esta etapa valida

O importador já possui extração PDF por layout/raw, OCR limitado a páginas esparsas ou com espaçamento suspeito, parser de questões e fila administrativa. Esta etapa adiciona uma camada determinística de qualidade ao manifesto:

- páginas com pouco texto extraído, que podem conter imagem/tabela ou exigir OCR/revisão;
- questões rejeitadas por enunciado curto/longo, quantidade ou sequência inválida de alternativas e espaçamento suspeito;
- enunciados que mencionam figuras, imagens, gráficos, tabelas, mapas ou outros elementos visuais;
- páginas processadas por OCR com confiança abaixo do limiar esperado;
- lacunas na numeração, somente quando o operador informa `expected_question_count` nos metadados.

## Contrato de revisão

O manifesto recebe `qualityReview` com sinalizadores, contagens e páginas/questões afetadas. `autoPublishAllowed` permanece sempre `false` e `humanReviewRequired` sempre `true`. Os alertas não substituem a revisão do PDF original, do gabarito definitivo ou dos direitos de reutilização.

A ausência de alertas não comprova que uma questão esteja factualmente correta nem que imagens/tabelas tenham sido interpretadas. A etapa não extrai conteúdo visual; identifica casos que exigem conferência humana. OCR continua limitado ao fluxo existente e não é aplicado indiscriminadamente a todas as páginas.

## Metadado opcional

`expected_question_count` aceita inteiro de 1 a 300. Quando informado, a revisão compara os números extraídos com a sequência esperada e sinaliza lacunas. Sem esse metadado, não presume que a numeração deva ser contínua.

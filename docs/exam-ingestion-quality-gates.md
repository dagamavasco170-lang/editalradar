# P1 — Quality gates para ingestão de provas

## O que esta etapa valida

O importador já possui extração PDF por layout/raw, OCR limitado a páginas esparsas ou com espaçamento suspeito, parser de questões e fila administrativa. Esta etapa adiciona uma camada determinística de qualidade ao manifesto:

- páginas com pouco texto extraído, que podem conter imagem/tabela ou exigir OCR/revisão;
- questões rejeitadas por enunciado curto/longo, quantidade ou sequência inválida de alternativas e espaçamento suspeito;
- enunciados que mencionam figuras, imagens, gráficos, tabelas, mapas ou outros elementos visuais;
- páginas processadas por OCR com confiança abaixo do limiar esperado;
- lacunas na numeração, somente quando o operador informa `expected_question_count` nos metadados.

## Contrato de revisão

O manifesto recebe `qualityReview` com sinalizadores, contagens e páginas/questões afetadas. Os alertas **não impedem a extração nem a preservação do candidato**. `autoPublishAllowed` permanece sempre `false` e `humanReviewRequired` sempre `true`. Uma questão parcial, com OCR abaixo do limiar, alternativa ausente ou estrutura ambígua deve permanecer no manifesto com `extraction_status: "needs_review"`, texto e alternativas reconhecidos, páginas de origem e motivos da revisão.

A validação estrutural classifica os candidatos; não é um filtro de descarte. A publicação continua sujeita à revisão do PDF original, do gabarito definitivo, dos direitos de reutilização e da rastreabilidade. A ausência de alertas não comprova fidelidade factual nem que imagens/tabelas tenham sido interpretadas.

A extração por imagem pode continuar com OCR abaixo de 92%. O percentual orienta reprocessamento e prioridade de revisão, não bloqueia a geração do candidato. Se uma página não produzir texto, o sistema registra a página vazia e a pendência no manifesto; não inventa conteúdo. A rota textual/tabular independente do gabarito pode ser tentada como evidência adicional, mas sua disponibilidade ou cobertura não deve apagar os resultados OCR já obtidos.

O manifesto recebe `qualityReview` com sinalizadores, contagens e páginas/questões afetadas. `autoPublishAllowed` permanece sempre `false` e `humanReviewRequired` sempre `true`. Os alertas não substituem a revisão do PDF original, do gabarito definitivo ou dos direitos de reutilização.

A ausência de alertas não comprova que uma questão esteja factualmente correta nem que imagens/tabelas tenham sido interpretadas. A etapa não extrai conteúdo visual; identifica casos que exigem conferência humana. OCR continua limitado ao fluxo existente e não é aplicado indiscriminadamente a todas as páginas. A rota textual/tabular independente do gabarito (pdfplumber + Camelot) é acionada apenas quando o OCR do gabarito fica abaixo de 92%; ela não é uma exceção ao limite de OCR. Essa rota exige camada textual nativa, hash e cobertura de páginas, associação inequívoca de seção, ausência de duplicidades/conflitos e cobertura integral do conjunto numérico. Mesmo aprovada estruturalmente, cada resposta fica com revisão visual humana obrigatória e não pode ser publicada automaticamente.

## Metadado opcional

`expected_question_count` aceita inteiro de 1 a 300. Quando informado, a revisão compara os números extraídos com a sequência esperada e sinaliza lacunas. Sem esse metadado, não presume que a numeração deva ser contínua.


## Segundo OCR para páginas com baixa confiança

Quando uma página de prova ou gabarito fica abaixo de 92% de confiança, o fluxo pode tentar uma segunda leitura somente nessa página: renderização do PDF em escala de cinza a 360 DPI, normalização de níveis, expansão moderada de contraste, correção de inclinação e nitidez, seguida de novas segmentações do Tesseract. O fallback é limitado a 20 páginas por documento para controlar custo e tempo.

O resultado original e as leituras alternativas permanecem como evidências. A melhor leitura pode ser selecionada por estrutura reconhecida e confiança, mas uma confiança baixa apenas adiciona sinalizadores e exige revisão humana. Não se deduzem respostas pelo enunciado, não se substitui o gabarito definitivo e não se libera publicação automaticamente.

Quando uma página de prova ou gabarito fica abaixo de 92% de confiança, o fluxo tenta uma segunda leitura somente nessa página: renderização do PDF em escala de cinza a 360 DPI, normalização de níveis, expansão moderada de contraste, correção de inclinação e nitidez, seguida de novas segmentações do Tesseract. O fallback é limitado a 20 páginas por documento para controlar custo e tempo.

O limiar de aceitação continua em 92%. A segunda leitura não deduz respostas pelo enunciado, não substitui o gabarito definitivo e não libera publicação por si só. Se a confiança permanecer abaixo do limite, a página/documento continua bloqueada para revisão, e a imagem original arquivada permanece a referência da conferência humana.

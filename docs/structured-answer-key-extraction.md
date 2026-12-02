# Extração estruturada de gabaritos oficiais

## Objetivo

Tratar grades de gabaritos como estruturas de células, não como texto corrido. O sistema precisa preservar o vínculo entre número da questão, resposta, cargo, caderno, página e região exata do PDF.

## Rota independente de OCR

O helper `scripts/structured_answer_key_extractor.py` usa:

- `pdfplumber` para recuperar texto nativo, palavras e coordenadas.
- Camelot 2.2 com `lattice`, `network` e `stream` para reconstruir tabelas com linhas, alinhamentos e espaços.
- O texto de cada célula vem da camada textual do próprio PDF. O modelo geométrico não completa nem inventa caracteres.
- Cada par número/resposta guarda página, tabela, linha/coluna e caixas delimitadoras das duas células.

O helper não executa OCR, não baixa arquivos, não usa API externa e não publica dados. Ele recebe apenas a cópia local validada pelo worker, verifica assinatura, tamanho, páginas e SHA-256, e produz um JSON temporário de evidências.

A rota estruturada é uma fonte complementar de evidência, não uma condição para aceitar o resultado OCR nem um substituto que apaga a leitura original. Pode ser tentada quando o OCR estiver fraco, mas sua ausência, ambiguidade ou cobertura parcial apenas gera sinalizadores para revisão.

O helper `scripts/structured_answer_key_extractor.py` usa:

- `pdfplumber` para recuperar texto nativo, palavras e coordenadas.
- Camelot 2.2 com `lattice`, `network` e `stream` para reconstruir tabelas com linhas, alinhamentos e espaços.
- O texto de cada célula vem da camada textual do próprio PDF. O modelo geométrico não completa nem inventa caracteres.
- Cada par número/resposta guarda página, tabela, linha/coluna e caixas delimitadoras das duas células.

O helper não executa OCR, não baixa arquivos, não usa API externa e não publica dados. Ele recebe apenas a cópia local validada pelo worker, verifica assinatura, tamanho, páginas e SHA-256, e produz um JSON temporário de evidências.

## Integração com a ingestão

A rota pode ser executada quando uma ou mais páginas do gabarito ficam abaixo de 92% no Tesseract. Esse valor é um gatilho de tentativa complementar, não um bloqueio da extração.

A rota estruturada pode produzir um candidato quando encontra texto nativo e tabelas reconhecíveis. Cada par número/resposta deve conservar a evidência disponível, mesmo quando houver lacunas ou divergências. Hash, página, cabeçalho de seção, duplicidades, conflitos e concordância com o parser são registrados como verificações. Ambiguidades não devem ser resolvidas por adivinhação.

A ausência de camada textual, seção ambígua, tabela incompleta ou divergência não pode apagar a extração OCR nem impedir o manifesto de questões. O resultado é marcado para revisão e as evidências de cada rota permanecem separadas.

A rota é executada somente quando uma ou mais páginas do gabarito ficam abaixo de 92% no Tesseract. O limite atual permanece intacto para OCR.

A rota estruturada pode produzir um candidato quando encontra texto nativo e tabelas sem ambiguidades. A ingestão ainda exige:

1. hash do PDF e cobertura integral de páginas;
2. cabeçalho de seção compatível com cargo/caderno;
3. associação única entre seção extraída e prova;
4. pares de células com quantidade e ordem coerentes;
5. nenhuma questão duplicada ou conflito entre tabelas;
6. correspondência de 100% entre os números do caderno e do gabarito;
7. concordância entre o parser e o mapeamento de células.

A divergência entre OCR e células é registrada como diagnóstico. O OCR abaixo do limite não é promovido a válido; a rota nativa é identificada separadamente.

## Revisão e publicação

A extração estruturada é sempre marcada com `answerKeyExtraction.requiresHumanReview=true`. A evidência privada de cada questão recebe a resposta original da célula, a resposta normalizada, a página, a tabela e as coordenadas das células do número e da alternativa.

O símbolo original `*` permanece na evidência. A normalização para `ANULADA` é apenas semântica e não substitui a fonte original.

A trava de publicação automática rejeita qualquer item cuja extração do gabarito esteja marcada para revisão. Um revisor precisa conferir a célula no PDF oficial e concluir a atestação de fidelidade já existente. Se a camada textual não existir, a seção não for identificável ou houver ambiguidade, o documento continua bloqueado.

## Dependências e testes

As versões do helper são fixadas em `scripts/requirements-pdf-structure.txt`. Os testes unitários cobrem cabeçalhos FGV, linhas numéricas/de respostas, preservação do símbolo de anulação, células vazias, contagens diferentes e conflitos/duplicidades.

## Fora do escopo desta primeira etapa

OpenDataLoader, LightOnOCR-3 e Surya permanecem candidatos do benchmark de modelos e não são dependências de produção nesta etapa. PaddleOCR continua isolado no workflow de benchmark, agora com reconhecimento de tabelas habilitado. Nenhum resultado geral de benchmark é tratado como precisão comprovada de gabarito. A adoção desses motores depende de testes iguais nos documentos oficiais, comparação visual e revisão de licença.

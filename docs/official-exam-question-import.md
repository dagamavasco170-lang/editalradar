# Importação de questões de provas oficiais

## Objetivo

Importar questões objetivas de PDFs publicados pela própria banca ou órgão, mantendo banca, concurso, cargo, ano, página, número original, alternativas, gabarito definitivo e hash do documento. O acervo é armazenado no Supabase do EditalRadar e compartilhado entre site e Android.

## Uma avaliação por fonte, não uma autorização por questão

O EditalRadar não exige comprovante individual para cada questão. A decisão de reutilização é registrada em nível de fonte e pode considerar publicação oficial, domínio público, licença aberta, autorização ou outra base documentada. O campo `question_reuse_status` guarda a decisão e o fundamento aplicável.

A disponibilidade pública do PDF não é tratada, isoladamente, como prova de que todo o conteúdo pode ser republicado. Questões que incorporam imagens, charges, mapas, tabelas ou textos de terceiros podem exigir avaliação separada. Os links para as provas oficiais permanecem disponíveis no catálogo, mesmo quando o texto da questão ainda não está liberado para publicação.

A Lei 9.610/1998 exclui textos de atos oficiais de proteção autoral (art. 8º, IV), mas também inclui a reprodução e a inclusão em base de dados entre as formas de utilização da obra (art. 29). O art. 46 prevê limitações e citações em condições específicas. Por isso, o sistema não presume nem que toda questão exige licença individual nem que qualquer prova pública pode ser copiada integralmente sem análise da fonte.

## Fluxo no banco

1. O worker valida que a página e o PDF são da fonte oficial e que a prova foi publicada.
2. Extrai o enunciado e as alternativas, preservando página e número.
3. Localiza o gabarito definitivo, confere a versão/caderno e associa cada resposta.
4. Com cobertura integral do gabarito, prepara os itens tecnicamente válidos.
5. No modo `stage`, grava-os em `study_exam_question_imports` como pendentes, com `rights_basis=not_assessed`. A fila é privada e não aparece para os estudantes.
6. No painel administrativo, a revisão é feita em nível de fonte e dos casos especiais do caderno. Após classificar a base de reutilização e conferir os itens, o administrador pode publicá-los.
7. A publicação grava questão e gabarito em tabelas separadas numa única transação, mantendo URL, hash, página, número e proveniência.

O modo `stage` preserva o trabalho de extração e permite que os itens sejam revisados; não os torna automaticamente públicos. O modo `publish` exige uma decisão de fonte documentada. A autorização não precisa ser repetida para cada item quando o mesmo fundamento cobre a prova/caderno.

## Captura integral das páginas e OCR

Nos modos `stage` e `publish`, antes de qualquer transcrição, o worker converte **todas** as páginas do PDF da prova e do gabarito definitivo em JPEG (240 DPI) e armazena os arquivos no bucket privado `official-exam-question-images`. Os caminhos são determinísticos por SHA-256 do documento e número da página (`<sha256>/page-0001.jpg`). As imagens são a fonte visual da leitura; o texto nativo interno do PDF não é consultado para transcrever questões ou respostas.

O importador primeiro renderiza todas as páginas da prova e do gabarito em JPEG a 240 DPI; só depois inicia o OCR. Nos modos `stage` e `publish`, o Tesseract lê exatamente os mesmos arquivos JPEG armazenados no bucket privado, não uma segunda renderização. No `dry-run` e na importação manual, todas as páginas também são renderizadas antes de iniciar a leitura. O OCR tenta os modos de segmentação 3, 6 e 11 do Tesseract, interrompendo as tentativas quando encontra leitura de alta confiança. **O texto final é exclusivamente o resultado do OCR da imagem**: não há comparação com texto nativo, mistura de fontes nem fallback para texto extraído do PDF. Toda página é processada; falha de renderização/OCR, página vazia ou confiança abaixo de 92% gera alerta e exige revisão. A cobertura é verificada para impedir transcrição parcial silenciosa. Para questões que atravessam páginas, a confiança registrada é a menor confiança entre todas as páginas que contêm o item; páginas de origem e falhas ficam rastreáveis no manifesto. Questões com OCR incompleto, confiança baixa ou sem rastreabilidade de página não passam pelo gate de publicação automática. O mesmo procedimento é aplicado ao gabarito definitivo. A identificação do tipo impresso na capa também é feita por OCR das imagens das primeiras páginas; a camada textual do PDF não é usada nem para esse diagnóstico auxiliar.

O OCR de texto não interpreta semanticamente imagens, gráficos, mapas ou charges. Para páginas associadas a questões que mencionam figuras, gráficos, tabelas, mapas, charges ou diagramas, existe uma análise multimodal opcional com Gemini `gemini-3.1-flash-lite`. Ela só é ativada quando `EXAM_VISION_ENABLED=true` e o secret `GEMINI_API_KEY` está configurado; fica desligada por padrão, não roda em dry-run, analisa no máximo 5 páginas por caderno e faz uma única chamada por página. A análise compara o texto OCR com a imagem e retorna texto/dados visíveis, descrição, incertezas e sugestões pontuais de correção do OCR. As sugestões são armazenadas no relatório de ingestão, sempre marcadas para conferência humana. O conteúdo original OCR não é substituído pela resposta do modelo, e uma questão com dependência visual continua bloqueada para publicação automática. O envio de imagens ao Google só ocorre após habilitação explícita dessa variável; sem ela, as páginas continuam na fila de revisão visual.

## Quality gates e revisão humana

O manifesto inclui `qualityReview`, com alertas determinísticos para páginas com pouco texto, questões rejeitadas por estrutura incompleta, dependência de conteúdo visual, OCR abaixo do limiar e lacunas de numeração quando `expected_question_count` é informado nos metadados. Os alertas indicam páginas e números de questão para facilitar a conferência.

`autoPublishAllowed` no resumo de qualidade permanece conservadoramente `false`. A etapa separada de publicação pode aceitar apenas questões textuais que passem por todos os gates individuais, com correspondência integral ao gabarito definitivo e decisão de direitos previamente registrada. Questões com OCR fraco/incompleto ou dependência visual permanecem em quarentena para revisão humana. A autopublicação é habilitada por padrão nas execuções agendadas e nos pushes para `main`; o modo manual também inicia em `publish`. Para desativá-la, defina explicitamente `EXAM_IMPORT_AUTOPUBLISH_ENABLED=false`; nesse caso a rotina usa `stage` somente se `EXAM_IMPORT_STAGING_ENABLED=true`, caso contrário usa `dry-run`. A publicação não é irrestrita: apenas fontes com `question_reuse_status=approved`, base de reutilização permitida e prova oficial publicada podem entrar no modo `publish`; cada questão ainda precisa passar pelos gates de integridade, OCR, dependência visual, associação ao caderno e correspondência com o gabarito definitivo. Itens que falharem ficam em quarentena. O workflow de PR continua executando dry-run sem credenciais. A camada preserva imagens de todas as páginas e executa OCR integral, mas ainda não interpreta semanticamente figuras, tabelas complexas ou fórmulas em imagem, nem comprova correção factual.

## Critérios de qualidade

- PDF obtido diretamente da banca ou órgão oficial; não copiar acervos de agregadores.
- Gabarito definitivo, não preliminar, e vínculo inequívoco com o caderno.
- Cobertura de 100% dos números do caderno, considerando anuladas e retificadas.
- Alternativas sequenciais, enunciado completo e sem dependência não capturada de imagens/tabelas/textos.
- SHA-256 e fingerprint para rastrear origem e impedir duplicatas.
- Questões incompletas, anuladas, ambíguas ou dependentes de OCR/elementos visuais ficam em quarentena.

## Importação manual de PDF

O utilitário `scripts/import-official-exam-pdf.mjs` também aceita um PDF local e gera um manifesto JSON. Ele não grava no Supabase. O painel administrativo recebe o manifesto e coloca os itens na fila privada, mantendo a conferência humana antes da publicação.

## Escopo

O EditalRadar armazena seus próprios registros e gabaritos. Não importa comentários, resoluções, índices, taxonomias ou a organização de dados de Qconcursos, Gran, PCI ou outros agregadores. As explicações aos estudantes serão produzidas e revisadas pelo próprio EditalRadar.

# Política de transcrição fiel de questões oficiais

## Regra obrigatória

Para toda questão proveniente de prova, edital, caderno ou gabarito oficial, a fonte primária é o PDF oficial publicado pelo órgão ou pela banca. O conteúdo armazenado e exibido deve reproduzir fielmente o documento, sem reescrita, paráfrase, correção editorial ou normalização silenciosa.

Preservar exatamente:
- enunciado, comandos, textos de apoio e notas;
- alternativas, identificadores e sua ordem;
- numeração, pontuação, acentuação, maiúsculas/minúsculas, terminologia e grafia;
- erros, inconsistências e peculiaridades que estejam impressos no documento;
- tabelas, fórmulas, símbolos, imagens, gráficos, mapas, charges e demais elementos visuais necessários à questão;
- quebras de parágrafo quando contribuírem para a estrutura ou sentido.

## Procedimento obrigatório de ingestão, OCR e revisão

1. Registrar a URL oficial, órgão/banca, identificação da prova, tipo/cor, ano, página, número da questão e hash do arquivo de origem sempre que disponíveis.
2. Extrair o texto sem tratar o resultado do parser/OCR como fonte de verdade.
3. Conferir cada questão e todas as alternativas contra o PDF oficial. Quando houver dúvida, consultar a renderização visual da página; não confiar apenas no texto extraído.
4. Detectar e corrigir perdas de espaços, hifenização de fim de linha, caracteres trocados, acentos, símbolos, ordem de colunas e limites entre questões somente com base no documento.
5. Não completar trechos ausentes por contexto, conhecimento jurídico, memória, outro caderno ou inferência. Não reconstruir imagem ausente com desenho substituto.
6. Se a fonte estiver ilegível, incompleta, indisponível ou ambígua, manter o registro em revisão manual e não publicá-lo.
7. Fazer conferência independente de enunciado e de cada alternativa. Uma validação estrutural, teste automatizado ou detecção de palavras concatenadas não comprova fidelidade.
8. Preservar o gabarito como dado separado. Só inserir ou alterar resposta quando houver gabarito oficial identificável; registrar anulações e retificações conforme a publicação oficial.
9. Manter proveniência e trilha de revisão. Não apagar o estado anterior nem substituir silenciosamente uma transcrição já revisada.
10. Antes de publicar, exigir confirmação de completude textual, alternativas, elementos visuais, fonte e gabarito. Questões com qualquer pendência ficam não publicadas.

## Automação e agentes

Toda automação, workflow, script, função, serviço, agente de IA, importador, OCR, rotina de backfill, migração, painel administrativo ou operação manual que leia, transforme, gere, corrija, classifique, deduplique, importe, exporte ou publique questões deve seguir esta política.

- Automatizações não podem publicar questões oficiais apenas porque passaram em verificações de formato, confiança do modelo ou pontuação.
- IA pode auxiliar na extração e apontar divergências, mas não pode inventar ou completar conteúdo. A autopublicação pode ocorrer sem intervenção humana somente quando a extração textual nativa do PDF, a numeração integral, todas as alternativas, o gabarito definitivo, a origem e os arquivos de evidência passarem por todos os controles determinísticos. OCR isolado, confiança estatística, parser ou IA não comprovam fidelidade literal.
- A autopublicação é o fluxo padrão para itens sem divergências detectadas: o worker confere SHA-256 do PDF e do gabarito, fingerprint, hash exato do enunciado/alternativas/resposta, cobertura integral do caderno e do gabarito, preservação das páginas e controles de direitos. OCR, imagens/gráficos/tabelas/diagramas, texto suspeito, questão ausente/anulada, gabarito incompleto ou conflitante, hash divergente e qualquer incerteza encaminham somente o item afetado para revisão manual; se a divergência afetar a identificação ou cobertura do caderno, todo o caderno fica bloqueado.
- A publicação automática não significa que a IA confirmou o que não conseguiu ler: ela só executa a publicação após todos os critérios automáticos serem satisfeitos. A revisão manual fica reservada às exceções e exige conferência direta do PDF, páginas da prova e gabarito arquivadas, fonte validada, hash do gabarito e anotação descritiva de no mínimo 80 caracteres. Registre a evidência e o método de publicação (automático ou revisão humana) de forma auditável.
- Transformações técnicas devem preservar o texto-fonte; qualquer mudança editorial deve ser explicitamente separada da transcrição original e nunca sobrescrevê-la.
- Se uma rotina não consegue acessar ou validar o PDF oficial, deve falhar de forma segura: colocar em revisão manual, sem publicar.
- Mudanças em código de questões devem incluir testes que protejam espaços, pontuação, acentos, ordem das alternativas, numeração, proveniência e estado de publicação.

## Escopo e distinção de conteúdo

Esta regra se aplica a questões apresentadas como oficiais ou derivadas de provas/documentos oficiais. Questões autorais do EditalRadar continuam sendo conteúdo original e não devem ser rotuladas como transcrição oficial. Não converter uma questão autoral em questão oficial nem misturar fontes. Regras de licença e direitos autorais continuam obrigatórias e independentes desta política.

## Gates reforçados\n\n- A autopublicação continua ativa e não deve ser desligada globalmente por causa das exceções.\n- A publicação automática exige parser identificado (`editalradar-exam-parser-v1`), páginas de evidência arquivadas e gates determinísticos aprovados.\n- A aprovação humana exige páginas da prova e gabarito arquivadas, origem validada, hash do gabarito e registro descritivo de conferência (mínimo 80 caracteres, além do marcador de hash).\n- O hash é um controle de integridade e vínculo, não uma prova autônoma de que a transcrição inicial corresponde literalmente ao PDF.\n\n## Critério de aceite

Uma questão oficial só está pronta para publicação quando sua transcrição completa foi comparada com o PDF oficial, todas as alternativas e elementos visuais foram verificados, a origem está rastreável e o gabarito está fundamentado em fonte oficial ou explicitamente marcado como indisponível/anulado. Na dúvida, não publicar.

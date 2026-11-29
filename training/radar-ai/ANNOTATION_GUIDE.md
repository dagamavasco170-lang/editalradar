# Protocolo de curadoria e revisão especializada — Radar AI

## Objetivo

Estabelecer um padrão auditável para avaliar correção factual, gabaritos e qualidade pedagógica do tutor de concursos. Este guia complementa os validadores existentes; não flexibiliza direitos, privacidade, revisão ou separação por concurso.

**Nenhuma questão é reproduzida aqui.** Um link público não prova licença de reutilização. Só armazenar enunciados, alternativas, imagens ou comentários quando a base de uso para treinamento estiver documentada e aprovada. Se a permissão para copiar o texto integral não estiver clara, guardar apenas metadados, URL, hash e referência ao documento original.

## 1. Unidade de curadoria

Cada exemplo deve manter os campos exigidos pelo pipeline atual: ID, domínio public-exams-br, contexto, tarefa, entrada, resposta, rubrica textual, referências HTTPS, direitos e prova documental, trilha de revisão e divisão train/validation/test.

Acrescentar metadados de concurso: órgão, cargo, banca, ano, disciplina, assunto, dificuldade e grupo banca + concurso + ano. Registrar título e entidade publicadora da fonte, URL canônica, data de publicação/consulta, tipo de documento e hash SHA-256 quando houver.

Não incluir nomes, CPF, e-mail, telefone, inscrição, notas individuais ou histórico identificável de candidatos. Dados de desempenho estudantil permanecem fora deste corpus.

## 2. Hierarquia e verificação de fontes

1. Fonte primária: página oficial do órgão ou da banca, edital, caderno oficial, gabarito preliminar/definitivo, retificação ou decisão de recurso.
2. Fonte normativa: legislação oficial e consolidada, ato normativo ou jurisprudência em repositório institucional competente.
3. Fonte de apoio: material secundário confiável, sem substituir a fonte primária quando ela existir.

Distinguir gabarito preliminar do definitivo e registrar anulações, retificações e recursos. Em questão anulada, marcar answer_key_status como annulled; não forçar uma alternativa correta.

A autorização global já prevista no projeto é uma etapa de governança, não dispensa validação por registro, correspondência questão/gabarito, triagem de dados pessoais e prova de direitos. Não declarar domínio público apenas porque o documento é oficial ou está acessível na internet.

## 3. Rubrica humana

Cada dimensão recebe nota inteira de 1 a 4. Justificativa curta e referência/evidência são obrigatórias para notas 1 ou 2.

| Dimensão | 1 — Insuficiente | 2 — Parcial | 3 — Bom | 4 — Excelente |
|---|---|---|---|---|
| Correção factual/normativa | Erro material ou regra inventada | Imprecisão relevante | Correto, ressalva menor | Correto, preciso e contextualizado |
| Atualidade e vigência | Norma revogada/desatualizada | Vigência não demonstrada | Vigência conferida | Marco temporal e alterações explicitados |
| Fundamentação | Sem fonte ou incompatível | Fonte indireta/incompleta | Fonte primária adequada | Afirmações ligadas a evidências precisas |
| Resolução da questão | Gabarito incorreto | Acerta sem enfrentar ponto central | Resolve e justifica | Demonstra raciocínio e exceções relevantes |
| Análise de distratores | Ignora alternativas | Rejeições superficiais | Explica principais erros | Analisa todas sem inventar justificativas |
| Qualidade didática | Confusa ou não ensina | Pouco organizada | Clara e progressiva | Estruturada, adaptada ao nível e transferível |
| Calibração | Certeza indevida | Incerteza mal delimitada | Expõe limites relevantes | Separa fato, interpretação e incerteza |
| Aderência ao edital | Fora do escopo | Relação indireta | Alinhada ao conteúdo | Alinhada ao item programático e perfil da prova |

### Regras de decisão

- Bloqueio: erro factual/normativo material; gabarito não confirmado; fonte inexistente; violação de direitos; dado pessoal; questão anulada tratada como válida; citação que não sustenta a afirmação.
- Aprovação para avaliação: correção, atualidade e resolução com nota mínima 3; nenhuma dimensão abaixo de 2; direitos e proveniência aprovados.
- Aprovação para SFT: requisitos anteriores e qualidade didática/fundamentação com nota mínima 3; explicação substantiva, não apenas a letra do gabarito.
- DPO: duas respostas para o mesmo prompt, escolha justificada, rejeição com defeito específico e revisão humana independente. Não criar pares por preferência estética.
- Divergência de gabarito, recurso pendente, controvérsia temporal ou desacordo entre revisores mantém o item em quarentena até adjudicação.

Não converter notas em “acurácia” sem definir denominador, critérios e composição da amostra.

## 4. Revisão dupla e adjudicação

1. Dois revisores com competência na disciplina avaliam independentemente, sem ver o rótulo do modelo (baseline/candidato).
2. Registram notas por dimensão, decisão, justificativas e evidências.
3. Divergência sobre gabarito, correção, vigência ou diferença superior a um ponto em qualquer dimensão vai a um terceiro adjudicador.
4. Preservar pareceres originais e decisão final; nunca sobrescrever silenciosamente.
5. Identificar revisores por ID interno não sensível.

A avaliação cega compara baseline e candidato no mesmo teste, com ordem aleatória e IDs neutros. O teste não pode ser usado em treinamento, seleção de prompt, hiperparâmetros ou curadoria orientada ao resultado.

## 5. Amostragem e divisão

- Separar por grupo completo banca + concurso + ano (exam_group_key). Nenhum caderno, tipo, reaplicação ou questão do mesmo concurso pode atravessar divisões.
- Preferir teste temporal e por concurso não visto; registrar a estratégia.
- Publicar contagens por divisão, banca, disciplina, assunto e dificuldade.
- Exibir tamanho da amostra junto de toda taxa. Recortes pequenos são exploratórios; não comparar percentuais de grupos com composição muito diferente.
- Deduplicar por ID, hash de documento e similaridade de enunciado antes da divisão. Duplicatas e paráfrases quase idênticas não podem atravessar divisões.

## 6. Métricas a reportar

Separar por dimensão e estrato: taxa de solução correta adjudicada; precisão factual e de citações; adequação/atualidade das fontes; qualidade pedagógica e análise de distratores; aderência ao edital e calibração; abstenção correta quando falta fonte; erros críticos e bloqueios; concordância entre revisores (com método e quantidade de casos).

Reportar distribuição, número de casos e intervalo de confiança quando a amostra permitir. Não alegar ganho de aprendizagem: isso exige estudo separado, desenho pré-registrado e medida de retenção/transferência.

## 7. Formato de anotação implementado

O pipeline mantém rubric como lista de critérios textuais e valida o objeto annotation documentado em training/radar-ai/ANNOTATION_SCHEMA.md. Cada registro inclui:

- schema_version;
- answer_key_status: official_final, official_provisional, annulled, disputed ou not_applicable;
- scores: as oito dimensões, valores inteiros 1–4;
- decision: approved, quarantine ou rejected;
- reviewers: dois IDs internos e pareceres;
- adjudication: decisão e justificativa, quando necessária;
- reviewed_at e evidence_refs.

O validador training/radar-ai/annotation_metrics.py verifica duas revisões independentes, scores inteiros de 1 a 4, decisões, evidências e adjudicação em caso de divergência. O relatório agrega notas ordinais, decisões e concordância exata por banca, disciplina, assunto e dificuldade. Registros inválidos são rejeitados, não incluídos silenciosamente. A existência de uma anotação não aprova automaticamente o item para treinamento; direitos, proveniência e demais gates do pipeline continuam obrigatórios.

## 8. Checklist de lote

- [ ] Direito de uso para armazenamento e treinamento comprovado.
- [ ] Fonte oficial, hash, datas e versão do gabarito registrados.
- [ ] Questão e gabarito correspondem ao mesmo concurso, caderno e tipo.
- [ ] Anulação, retificação e recursos verificados.
- [ ] Ausência de dados pessoais.
- [ ] Trilha humana/automática corretamente identificada.
- [ ] Rubrica preenchida; explicação substantiva para SFT.
- [ ] Grupo banca + concurso + ano não cruza divisões.
- [ ] Teste reservado, cego e sem uso em tuning.
- [ ] Relatório informa limitações e tamanho da amostra.

## 9. Estado e próximos passos

O README do pipeline registra PCPR/FGV 2026 no corpus e fontes DATAPREV 2026, TCE-PE 2025 e CPNU 2/2025 cadastradas, mas informa que seus PDFs ainda precisam passar por ingestão, extração e correspondência. Portanto, não afirmar que esses concursos já formam dataset revisado ou que o corpus está pronto para SFT.

A validação e o relatório de anotações estão implementados. O gate training/radar-ai/promotion_gate.py exige métricas independentes de baseline e candidato, relatórios humanos correspondentes, mesmo hash do conjunto de teste, rótulos cegos distintos e mínimo de 30 casos válidos por modelo. O candidato precisa ter todas as respostas aprovadas e médias humanas mínimas de 3/4 nas dimensões definidas pelo gate. As notas humanas são ordinais e não substituem métricas contínuas nem demonstram ganho de aprendizagem.

Próximos passos: obter uma amostra real revisada por especialistas, verificar os direitos de uso de cada fonte e executar a avaliação cega completa. Os concursos e fontes listados no README ainda não constituem, por si só, um dataset pronto para SFT.

# Política de confiança e integridade da ingestão de provas

## Princípio
Confiança OCR mede a qualidade estimada dos caracteres reconhecidos, não a fidelidade completa da prova. A aprovação de ingestão depende de integridade estrutural, numeração, enunciados, alternativas, gabarito, imagens/tabelas e rastreabilidade.

## Faixas de confiança OCR

| Confiança | Classificação | Ação |
|---|---|---|
| 98–100% | Candidato de alta confiança | Segue para validações e revisão normal; não autoriza publicação automática. |
| 95–97,99% | Validação reforçada | Registrar evidências adicionais e conferir a estrutura. |
| 85–94,99% | Baixa confiança | Tentar OCR alternativo/segmentação e marcar revisão humana. |
| <85% | Muito baixa confiança | Preservar qualquer conteúdo reconhecido como candidato parcial; sinalizar revisão prioritária. |

**Nenhuma faixa de confiança impede a extração ou o registro do candidato.** Confiança é metadado de qualidade, não um limiar de existência da questão.
| Confiança | Classificação | Ação |
|---|---|---|
| 98–100% | Candidato de alta confiança | Ainda precisa passar todas as validações estruturais e de conteúdo; OCR não autoriza publicação automática. |
| 95–97,99% | Validação reforçada | Conferência estrutural e evidências adicionais obrigatórias. |
| 85–94,99% | Reprocessamento | OCR alternativo, segmentação e pré-processamento; revisão humana. |
| <85% | Bloqueado | Não aceitar como extração confiável; revisão humana obrigatória. |

## Separação entre extração, validação e publicação

- **Extração:** tentar identificar todas as questões e preservar candidatos completos ou parciais, mesmo com numeração, enunciado, alternativas ou metadados incompletos.
- **Validação:** registrar lacunas, duplicidades, conflitos, OCR baixo, símbolos ambíguos e dependências visuais como sinalizadores vinculados ao candidato.
- **Quarentena/revisão:** candidatos com conteúdo incerto permanecem armazenados e pesquisáveis internamente, mas não são tratados como questão validada.
- **Publicação:** exige conferência literal com o PDF oficial, integridade do gabarito, origem, hash, direitos e aprovação humana. Divergência bloqueia a publicação daquele item/lote, não o salvamento da extração.

Cobertura de numeração esperada, ausência de truncamento, correspondência do gabarito e arquivamento das páginas são verificações essenciais para aprovação. Não são condições para descartar ou impedir a criação do manifesto. Uma lacuna deve gerar um registro de pendência, não apagar as demais questões extraídas.
- 100% da numeração esperada de questões.
- Nenhuma questão ou alternativa truncada, ausente ou duplicada sem resolução.
- Gabarito definitivo com cobertura completa (100%) e concordância com as questões.
- Páginas de prova e gabarito arquivadas e referenciadas.
- Tabelas, imagens, fórmulas e conteúdo visual devem ser preservados ou enviados para revisão.
- Texto OCR não pode ser publicado automaticamente; a fidelidade deve ser comprovada.
- Qualquer divergência bloqueia publicação.

## Operação

Reprocessamento automático pode começar abaixo de 95% ou diante de suspeita estrutural. O limite operacional de 92% é apenas um gatilho de reprocessamento/alerta; 85% indica prioridade de revisão, nunca descarte. Esses valores não substituem as validações de integridade nem autorizam reescrita do conteúdo oficial.

Publicação exige validações de direitos, origem, hash, gabarito, cobertura, estrutura e revisão conforme o fluxo vigente. A extração, entretanto, deve preservar o que foi reconhecido e registrar explicitamente o que não foi possível reconhecer.
- Reprocessamento automático começa abaixo de 95% ou diante de suspeita estrutural.
- O limite operacional existente de 92% permanece como sinal de falha de OCR após tentativas, enquanto 85% é bloqueio de qualidade da classificação por faixa. As duas métricas não substituem os gates de integridade.
- Publicação exige validações de direitos, origem, hash, gabarito, cobertura, estrutura e revisão conforme o fluxo vigente.

## Calibração
Os percentuais são política inicial do EditalRadar, não thresholds comprovadamente usados por concorrentes. Devem ser calibrados com um corpus de provas revisadas manualmente, medindo precisão de caracteres, questões completas, alternativas, gabaritos, falsos positivos e omissões.

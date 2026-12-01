# Política de confiança e integridade da ingestão de provas

## Princípio
Confiança OCR mede a qualidade estimada dos caracteres reconhecidos, não a fidelidade completa da prova. A aprovação de ingestão depende de integridade estrutural, numeração, enunciados, alternativas, gabarito, imagens/tabelas e rastreabilidade.

## Faixas de confiança OCR
| Confiança | Classificação | Ação |
|---|---|---|
| 98–100% | Candidato de alta confiança | Ainda precisa passar todas as validações estruturais e de conteúdo; OCR não autoriza publicação automática. |
| 95–97,99% | Validação reforçada | Conferência estrutural e evidências adicionais obrigatórias. |
| 85–94,99% | Reprocessamento | OCR alternativo, segmentação e pré-processamento; revisão humana. |
| <85% | Bloqueado | Não aceitar como extração confiável; revisão humana obrigatória. |

## Gates obrigatórios, independente da confiança
- 100% da numeração esperada de questões.
- Nenhuma questão ou alternativa truncada, ausente ou duplicada sem resolução.
- Gabarito definitivo com cobertura completa (100%) e concordância com as questões.
- Páginas de prova e gabarito arquivadas e referenciadas.
- Tabelas, imagens, fórmulas e conteúdo visual devem ser preservados ou enviados para revisão.
- Texto OCR não pode ser publicado automaticamente; a fidelidade deve ser comprovada.
- Qualquer divergência bloqueia publicação.

## Operação
- Reprocessamento automático começa abaixo de 95% ou diante de suspeita estrutural.
- O limite operacional existente de 92% permanece como sinal de falha de OCR após tentativas, enquanto 85% é bloqueio de qualidade da classificação por faixa. As duas métricas não substituem os gates de integridade.
- Publicação exige validações de direitos, origem, hash, gabarito, cobertura, estrutura e revisão conforme o fluxo vigente.

## Calibração
Os percentuais são política inicial do EditalRadar, não thresholds comprovadamente usados por concorrentes. Devem ser calibrados com um corpus de provas revisadas manualmente, medindo precisão de caracteres, questões completas, alternativas, gabaritos, falsos positivos e omissões.

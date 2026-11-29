# Esquema operacional de anotação especializada

Este arquivo complementa o protocolo de curadoria de provas. Não substitui autorização de direitos, verificação da fonte oficial, revisão humana ou separação de concursos.

## Formato do objeto annotation

Cada linha do JSONL de revisão deve manter o objeto de resposta gerado e acrescentar annotation:

```json
{
  "schema_version": "1.0",
  "answer_key_status": "official_final",
  "decision": "approved",
  "scores": {
    "factual_accuracy": 3,
    "currency": 3,
    "grounding": 3,
    "solution": 3,
    "distractor_analysis": 3,
    "pedagogical_quality": 3,
    "calibration": 3,
    "syllabus_alignment": 3
  },
  "reviewers": [
    {"reviewer_id": "expert-a", "decision": "approved", "scores": {"factual_accuracy":3,"currency":3,"grounding":3,"solution":3,"distractor_analysis":3,"pedagogical_quality":3,"calibration":3,"syllabus_alignment":3}},
    {"reviewer_id": "expert-b", "decision": "approved", "scores": {"factual_accuracy":3,"currency":3,"grounding":3,"solution":3,"distractor_analysis":3,"pedagogical_quality":3,"calibration":3,"syllabus_alignment":3}}
  ],
  "reviewed_at": "2026-11-29T12:00:00Z",
  "evidence_refs": [{"title": "Documento oficial", "url": "https://fonte.oficial.gov.br/documento"}]
}
```

O exemplo é ilustrativo: o validador exige as oito dimensões em cada objeto scores. Os dois reviewer_id devem ser distintos. Sem divergência, os dois pareceres e o resultado final precisam coincidir exatamente. Qualquer diferença de decisão ou nota exige adjudication por terceiro revisor, com reviewer_id distinto, decisão, as oito notas finais e justificativa de pelo menos 20 caracteres. O resultado final deve corresponder à adjudicação.

answer_key_status aceita official_final, official_provisional, annulled, disputed ou not_applicable. decision aceita approved, quarantine ou rejected. As notas são inteiros de 1 a 4. evidence_refs deve ser uma lista de referências HTTPS.

## Relatório

Execute:

```bash
python training/radar-ai/annotation_metrics.py --input candidate-review-annotated.jsonl --output candidate-human-metrics.json
```

O relatório apresenta contagens, distribuição de decisões, médias ordinais, concordância exata e estratos por banca, disciplina, assunto e dificuldade. Linhas inválidas são rejeitadas e listadas, nunca incluídas silenciosamente.

As notas são avaliações humanas ordinais, não acurácia automática, não probabilidade e não evidência de ganho de aprendizagem. A proporção de decisões aprovadas descreve a amostra revisada; não é taxa de acerto do modelo. Sempre publicar contagem junto de percentuais e tratar amostras pequenas como exploratórias.

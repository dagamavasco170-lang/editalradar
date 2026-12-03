# Geração cega para benchmark do Professor IA

## Separação de fluxos

A Edge Function de produção `radar-ai-tutor` continua inalterada. Ela recebe gabarito e justificativa no contexto e atende o estudante com suas próprias regras de autenticação, tentativa e revisão. Por isso, suas respostas não são usadas como amostra cega.

O fluxo deste benchmark é separado: o gerador local envia ao Gemini exclusivamente o enunciado e as alternativas. Não envia gabarito, justificativa, URL da prova, classificação, dados de revisores, histórico de aluno ou resposta prévia. O modelo usado é `gemini-3.1-flash-lite`, o mesmo identificador atualmente configurado no tutor de produção; isso não significa que a chamada local execute a Edge Function ou reproduza todo o seu pipeline.

## Execução

1. Exporte o pacote oficial de revisão:
   `npm run export:radar-ai-human-review-pack -- --limit 30`
2. Configure `GEMINI_API_KEY` apenas no ambiente local.
3. Gere respostas cegas:
   `node scripts/generate-radar-ai-blind-benchmark.mjs --limit 30`
4. O resultado é criado em `.cache/radar-ai-blind-responses.json`, com permissão restrita e sem sobrescrever arquivo existente.

O gerador processa os casos sequencialmente e interrompe a execução no primeiro erro; respostas já geradas não são gravadas parcialmente. Nenhum dado é escrito no Supabase. O pacote de saída registra modelo, versão do prompt, timestamp, hash da questão e hash da resposta.

## Revisão

A resposta cega deve ser revisada sem exibir o gabarito ao revisor pedagógico. O especialista pode consultar o gabarito oficial em etapa separada, depois de congelada a resposta. O arquivo com gabarito deve permanecer restrito ao especialista; não compartilhar o pacote completo com revisores que precisam permanecer cegos.

Depois da geração, vincule cada resposta ao caso pelo `caseId`, registre as avaliações independentes e o hash exato da resposta no contrato `runHumanReviewedTutorBenchmark`. Não preencher avaliações automaticamente. A geração cega, por si só, não comprova acurácia, fidelidade da transcrição ou qualidade pedagógica.

## Integridade e limites

- O texto original da questão não é corrigido nem normalizado.
- O gerador usa uma lista explícita de campos permitidos para montar o prompt.
- O gabarito e a justificativa oficial nunca são interpolados no prompt.
- O gerador não chama a Edge Function de produção, não grava no banco e não inclui dados de estudantes.
- O uso do mesmo identificador de modelo não garante igualdade de parâmetros, contexto, ferramentas, versão efetiva ou comportamento da Edge Function.
- Respostas e decisões humanas continuam pendentes até execução e revisão reais.

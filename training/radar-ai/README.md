# Radar AI — treinamento especializado em concursos públicos

Este pipeline prepara o primeiro ciclo de treinamento de um modelo pequeno especializado em concursos públicos brasileiros.

## Método

1. Modelo-base pré-treinado: candidato inicial Qwen/Qwen3-0.6B (0,6 bilhão de parâmetros; licença Apache 2.0 no repositório oficial). A escolha é provisória e será comparada em benchmark em português.
2. Especialização de domínio: exemplos autorizados sobre editais, órgãos, cargos, bancas, provas, disciplinas e legislação relevante.
3. SFT com LoRA: exemplos aprovados ensinam explicação de matérias, análise de alternativas, resolução de questões, diagnóstico de erros, planejamento e análise de edital.
4. DPO com LoRA: pares de respostas escolhidas e rejeitadas, revisados por humanos, ensinam preferências de precisão, clareza, fundamentação e aderência ao edital.
5. Avaliação independente: conjunto de teste separado e revisado por humanos.
6. Promoção conservadora: exige pelo menos 30 avaliações humanas, notas mínimas por dimensão, mesmo conjunto de teste e nenhuma regressão relevante.

Não treinamos um foundation model do zero. Esse processo exigiria uma quantidade de dados e recursos computacionais incompatível com custo zero. LoRA adapta apenas uma pequena parte dos parâmetros por meio de adaptadores.

## Governança de dados

Todo exemplo precisa declarar o domínio public-exams-br, contexto de concurso, tarefa aceita, direito de uso, referências HTTPS e split train/validation/test. A trilha pode ser uma revisão humana identificada ou uma curadoria automática amparada por autorização global ativa e filtros objetivos de qualidade. Curadoria automática nunca é registrada como revisão humana. Em SFT de provas oficiais, o grupo de separação é banca + concurso + ano: cadernos e tipos da mesma seleção não podem atravessar treino, validação e teste. São necessários ao menos três concursos distintos para liberar um split de avaliação.

Questões e provas oficiais publicadas podem ser incorporadas em lote sob a autorização global expressa registrada no ledger `radar_ai_training_authorizations`; não é necessário confirmar direito de uso questão por questão. Cada item ainda passa por filtros automáticos de publicação verificada, registro de direitos aceito, gabarito correspondente a uma alternativa, links HTTPS, hash do documento e triagem de dados pessoais. A autorização do responsável não substitui essas verificações técnicas nem constitui, por si só, uma conclusão jurídica independente. Conteúdo autoral/licenciado segue sua própria trilha. Dados de desempenho dos estudantes permanecem separados.

## Curadoria e revisão especializada

Siga training/radar-ai/ANNOTATION_GUIDE.md para proveniência, direitos, hierarquia de fontes, rubrica e adjudicação. O formato operacional e a validação estão em training/radar-ai/ANNOTATION_SCHEMA.md e training/radar-ai/annotation_metrics.py. A promoção usa os dois relatórios humanos no gate descrito abaixo; nenhuma dessas etapas substitui a comprovação de direitos nem autoriza automaticamente conteúdo para SFT.

## Executar em Kaggle ou Colab gratuitos

Instale training/radar-ai/requirements.txt. Se necessário, instale PyTorch com a versão CUDA compatível com o runtime gratuito disponível.

Preparar SFT:
python training/radar-ai/prepare_dataset.py --method sft --input approved-examples.jsonl --output-dir /kaggle/working/radar-data

Treinar SFT:
python training/radar-ai/train_sft.py --data-dir /kaggle/working/radar-data --output-dir /kaggle/working/radar-sft

Preparar pares DPO:
python training/radar-ai/prepare_dataset.py --method dpo --input approved-preferences.jsonl --output-dir /kaggle/working/radar-pref

Treinar DPO a partir do adaptador SFT:
python training/radar-ai/train_dpo.py --data-dir /kaggle/working/radar-pref --sft-adapter /kaggle/working/radar-sft --output-dir /kaggle/working/radar-dpo

Gere uma fila de revisão humana a partir do split de teste:
python training/radar-ai/evaluate.py --test-file /kaggle/working/radar-data/sft-test.jsonl --adapter /kaggle/working/radar-dpo --label candidate --output /kaggle/working/candidate-review.jsonl

Execute também o baseline sem --adapter e use --label baseline. Para o candidato, use --label candidate. Os rótulos são identificadores cegos distintos; mantenha a correspondência dos IDs de caso e o mesmo arquivo de teste. Avaliadores independentes devem preencher as anotações sem conhecer a identidade do modelo.

## Anotação especializada e relatório estratificado

A fila gerada por evaluate.py deve ser revisada por duas pessoas distintas. Consulte training/radar-ai/ANNOTATION_SCHEMA.md para o formato JSON obrigatório e as regras de adjudicação. Em cada registro, acrescente annotation com schema_version 1.0, answer_key_status, decision, scores, reviewers, reviewed_at e evidence_refs. Cada parecer em reviewers contém reviewer_id, decision e as oito notas inteiras (1–4): factual_accuracy, currency, grounding, solution, distractor_analysis, pedagogical_quality, calibration e syllabus_alignment. Se houver qualquer divergência, inclua adjudication com reviewer_id de uma terceira pessoa, decision, scores e justificativa de pelo menos 20 caracteres; o resultado final deve corresponder à adjudicação. Veja training/radar-ai/ANNOTATION_SCHEMA.md.

Gere o relatório após preencher as anotações:
python training/radar-ai/annotation_metrics.py --input /kaggle/working/candidate-review-annotated.jsonl --output /kaggle/working/candidate-human-metrics.json

O relatório valida as anotações, rejeita registros inconsistentes e agrupa notas, decisões e concordância exata por banca, disciplina, assunto e dificuldade. Cada linha herda o hash do conjunto de teste e o rótulo cego da fila. As médias são notas ordinais de revisão humana (1–4), e não acurácia automática nem ganho de aprendizagem.

A promoção exige quatro arquivos: métricas independentes baseline/candidate (com as dimensões contínuas 0–1 já definidas) e os dois relatórios humanos correspondentes. Os relatórios precisam identificar o mesmo hash e a mesma quantidade de casos, mas rótulos baseline/candidate distintos. O candidato precisa ter pelo menos 30 anotações válidas, nenhuma inválida, todas as respostas aprovadas pelos revisores e médias mínimas de 3/4 em correção factual, fundamentação, qualidade pedagógica, aderência ao edital e calibração. O baseline também precisa de 30 anotações válidas para comparação. As notas ordinais humanas são um gate adicional; nunca são convertidas em acurácia ou substituem as métricas contínuas independentes.

Execute o gate:
python training/radar-ai/promotion_gate.py --baseline baseline-metrics.json --candidate candidate-metrics.json --baseline-human-report baseline-human-metrics.json --candidate-human-report candidate-human-metrics.json

Sem os dois relatórios humanos, o gate reprova. Nenhuma promoção automática, publicação ou deploy é executado por esse comando.

## Custo, privacidade e limites

Kaggle e Colab gratuitos têm cotas, filas, interrupções e disponibilidade variável; não garantem treinamento contínuo nem inferência 24 horas por dia. Os scripts não criam máquina paga nem usam fallback para API paga. A ingestão automática de provas também não chama Gemini ou outra API externa de IA: questões com espaçamento suspeito ficam em quarentena, sem correção paga. Treinamento acontece fora das Edge Functions. Nunca coloque chaves Supabase ou dados pessoais em notebooks públicos. Datasets, pesos e checkpoints não devem ser enviados ao Git.

A função `radar-ai-training` mantém a sessão de administrador para operações administrativas, mas a curadoria oficial é automática e em lote: ela consulta a autorização global ativa, valida cada questão e grava `auto_approved` com trilha de curadoria, sem preencher falsamente `reviewed_by`. A exportação SFT inclui tanto exemplos revisados por humanos quanto exemplos `auto_approved` vinculados a uma autorização ativa. O lote mantém concursos completos no mesmo split: todos os PDFs, cadernos e tipos da mesma banca, concurso e ano permanecem juntos. O corpus atualmente importado contém gabaritos oficiais, mas as explicações associadas são apenas referências ao gabarito definitivo; esses itens entram como tarefa `source-validation`/gabarito oficial, sem inventar justificativas pedagógicas. Conteúdo pedagógico detalhado só entra quando a fonte trouxer uma explicação substantiva ou após enriquecimento separado com validação de evidências. DPO e a avaliação independente continuam exigindo revisão humana. O pipeline ainda não inicia treinamento sozinho, não hospeda inferência nem publica uma nova versão.


## Primeiro treinamento gratuito

O notebook `training/radar-ai/radar_ai_first_sft_colab.ipynb` funciona no Colab gratuito e no Kaggle com GPU gratuita, verifica a disponibilidade de GPU, localiza ou recebe o JSONL exportado e bloqueia o treinamento quando não há três concursos independentes ou teste suficiente. Não escolhe runtime pago nem faz promoção automática. O corpus atual contém apenas a PCPR/FGV 2026, portanto ainda não está pronto para SFT: foram cadastradas novas fontes oficiais DATAPREV 2026, TCE-PE 2025 e CPNU 2/2025, mas os respectivos PDFs precisam passar pela ingestão, extração e correspondência automatizadas antes de integrar o dataset.

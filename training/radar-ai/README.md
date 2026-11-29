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

Todo exemplo precisa declarar o domínio public-exams-br, um contexto permitido de concurso, tarefa aceita, revisão humana aprovada e identificada, direito de uso liberado, referências HTTPS e split train/validation/test. Dados pessoais, exemplos genéricos, fontes sem direitos claros, duplicatas e registros sem trilha de revisão são rejeitados.

Questões oficiais publicadas podem ser usadas neste projeto conforme a autorização informada pelo responsável, desde que a questão importada tenha revisão de direitos aceita no EditalRadar e a curadoria administrativa registre a origem, o link de publicação e a confirmação específica de uso em treinamento. Conteúdo autoral e licenciado também exige registro de fundamento. Dados de desempenho dos estudantes devem ficar separados e não entram automaticamente no conjunto geral.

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

Execute também o baseline sem --adapter. Avaliadores devem comparar as respostas sem saber qual é o candidato e preencher métricas agregadas em JSON para promotion_gate.py. Não promova o modelo usando a avaliação dele próprio.

## Custo, privacidade e limites

Kaggle e Colab gratuitos têm cotas, filas, interrupções e disponibilidade variável; não garantem treinamento contínuo nem inferência 24 horas por dia. Os scripts não criam máquina paga nem usam fallback para API paga. Treinamento acontece fora das Edge Functions. Nunca coloque chaves Supabase ou dados pessoais em notebooks públicos. Datasets, pesos e checkpoints não devem ser enviados ao Git.

A função administrativa `radar-ai-training` permite listar as questões publicadas, curar exemplos individualmente ou incluir em lote as questões oficiais com revisão de direitos aceita, publicação verificada, gabarito e justificativa disponíveis; também exporta somente registros SFT/DPO aprovados para JSONL. O lote distribui documentos inteiros entre treino, validação e teste, sem separar questões da mesma prova. A função exige sessão verificada e `app_metadata.role=admin`; as tabelas permanecem privadas. O pipeline ainda não inicia treinamento sozinho, não hospeda inferência nem publica uma nova versão. Primeiro será necessário formar um dataset autorizado e representativo. O modelo 0.6B pode ser insuficiente para questões complexas; só será escolhido após benchmarking.


## Primeiro treinamento gratuito

O notebook `training/radar-ai/radar_ai_first_sft_colab.ipynb` orienta a exportação administrativa do JSONL, validação, treinamento SFT com LoRA em uma GPU gratuita do Colab, avaliação baseline/candidato e download do adaptador. Ele encerra a execução se não houver GPU gratuita; não escolhe runtime pago nem faz promoção automática.

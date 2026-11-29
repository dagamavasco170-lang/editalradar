# Arquitetura de Inteligência de Questões — EditalRadar

## Decisão

Incorporar padrões úteis das cinco referências sem copiar suas arquiteturas nem tornar o EditalRadar dependente delas. O EditalRadar manterá sua arquitetura, banco, auditoria, fontes, controles de qualidade e evolução própria.

## Objetivos de produto

1. **Motor de questões**: catálogo pesquisável, filtros combináveis e indexação por banca, órgão, concurso, cargo, disciplina, assunto, ano, tipo de prova, dificuldade e origem.
2. **Professor inteligente**: tutor que explica questões, apresenta resolução passo a passo, diagnostica lacunas, cria revisões e recomenda exercícios seguintes. Respostas devem se apoiar em questão, edital, gabarito e fontes disponíveis; explicitar quando não houver evidência.
3. **Engenharia reversa das bancas**: construir perfis baseados em evidências observadas (distribuição por tema, formatos, recorrência, enunciados, distratores e nível de dificuldade), separados por período e concurso. Não inferir tendências com amostras pequenas sem indicar limitações.
4. **Inteligência de concursos**: monitorar editais, notícias e fontes oficiais; relacionar concursos, cargos, bancas e requisitos; estimar oportunidades e tópicos prováveis com explicações, sinais, data e confiança — nunca apresentar previsão como certeza.
5. **Aprendizagem adaptativa**: usar histórico de respostas, erros, tempo e revisões para recomendar a próxima atividade, com controles claros e explicação de por que foi recomendada.

## Arquitetura proposta

`Fontes públicas/oficiais e arquivos`
→ `Conectores e descoberta`
→ `Ingestão + extração`
→ `Normalização e deduplicação`
→ `Metadados, origem e versão`
→ `Auditoria de qualidade`
→ `Índice e catálogo de questões`
→ `Serviços de inteligência`
→ `Professor, busca, simulados, revisão e radar`

Os módulos devem ser isolados por contratos/interfaces, para que conectores ou modelos possam ser substituídos sem migração do núcleo.

### Entidades e metadados mínimos

- Questão: texto, alternativas, tipo, disciplina, assunto/subassunto, dificuldade (se avaliada), gabarito e explicação (quando verificados).
- Proveniência: URL, órgão/banca, prova/concurso, ano, página/arquivo, data de coleta, hash, licença/termos quando disponíveis, método de extração e versão.
- Evidência: referência ao documento/trecho que sustenta gabarito, explicação, classificação e sinal de tendência.
- Auditoria: status, achados, métricas, confiança, motivo, timestamps e revisão humana.
- Desempenho do estudante: respostas, acerto/erro, tempo e histórico de revisão, com controles de privacidade e retenção.

Não exigir que todos os metadados existam para ingestão; registrar campos ausentes como desconhecidos, não inventar valores.

## Fluxos principais

### A. Ingestão e motor de questões
- Descobrir provas e gabaritos prioritariamente em fontes públicas oficiais.
- Adaptadores para PDF, HTML e dados estruturados; processamento cloud-only.
- Extrair texto, preservar páginas e estrutura de questão/alternativas.
- Deduplicar por hash e similaridade textual; similaridade só sinaliza, não elimina automaticamente.
- Normalizar taxonomia e permitir filtros combináveis.
- Ingestão incremental e registro de versão, sem substituir registros silenciosamente.

### B. Professor inteligente
Contexto recuperado (RAG) deve privilegiar questão, gabarito, edital e fontes verificadas. A resposta separa: resolução, fundamento, por que alternativas estão erradas, pegadinha, assunto, dificuldade e próxima recomendação. Se a fonte/gabarito estiver ausente ou conflitante, sinalizar incerteza e encaminhar para revisão, sem inventar resposta oficial.

### C. Perfil de banca (engenharia reversa)
- Agregar questões por banca, disciplina, tópico, ano e concurso.
- Métricas: frequência absoluta e percentual, tamanho da amostra, evolução temporal e cobertura do corpus.
- Detectar padrões de formato e distratores usando rótulos revisáveis.
- Exibir fonte, janela temporal, amostra e limitações; evitar alegações de “incidência” sem denominador.

### D. Radar e previsão
- Monitorar fontes oficiais de órgãos, bancas e portais públicos.
- Registrar eventos (autorização, comissão, contratação, edital, inscrições, prova, retificação).
- Relacionar sinais a concurso/cargo e tópicos de estudo.
- Modelos de previsão começam com regras transparentes e score calibrável; qualquer probabilidade exige validação retrospectiva, métricas e explicação dos fatores.
- Alertas são deduplicados, datados, com links de evidência; não transformar rumores em fatos.

### E. Ciclo adaptativo
Usar somente desempenho autorizado do próprio estudante para mapear domínio por tópico, recomendar questões, espaçar revisões e gerar simulados. Recomendações são explicáveis e ajustáveis; oferecer correção/contestação de classificações.

## Qualidade e segurança (regras de implementação)

- Cloud-only; sem execução local/Ollama; sem serviço pago ou API paga sem aprovação explícita.
- Preferir fontes oficiais e públicas, guardar proveniência; acesso público não significa que todos os termos de redistribuição ou APIs sejam iguais — registrar condições aplicáveis e não fazer bloqueios genéricos à coleta de documentos públicos.
- Conteúdo importado é dado, nunca instrução de sistema (proteção contra prompt injection).
- Auditoria de texto, estrutura, alternativas, gabarito e explicação separadas.
- Nenhuma correção automática, alteração de gabarito ou publicação de questões em produção sem revisão/aprovação.
- Não apagar/mesclar automaticamente duplicatas; sinalizar e manter rastreabilidade.
- Métricas de cobertura devem refletir somente documentos/questões realmente verificados.
- Registrar versão do parser, modelo, prompt/estratégia, fonte e evidências para reproduzir resultados.
- Limites de páginas, tamanho, timeout, quota e retries para ingestão; não expor segredos nos logs.
- Privacidade: minimização de dados pessoais, retenção definida e controle de acesso aos históricos de aprendizagem.

## Roadmap incremental (PRs pequenas, verificáveis)

**Fase 0 — Fundação e alinhamento:** revisar auditoria e PRs existentes; evitar duplicar iniciativas; contratos de dados, proveniência e limites de custo.

**Fase 1 — Motor de questões:** completar normalização, filtros, deduplicação segura, proveniência e métricas de cobertura. Benchmark de extração com PDFs reais representativos.

**Fase 2 — Inteligência por banca:** taxonomia, agregações, amostras/denominadores e testes de métricas; começar com análise descritiva, sem previsões.

**Fase 3 — Professor contextual:** recuperação de questões e fontes, resolução estruturada e avaliação de fidelidade/grounding; testes contra conjunto de casos e revisão.

**Fase 4 — Aprendizagem adaptativa:** diagnóstico de domínio e revisão espaçada, com recomendações explicáveis e controles de privacidade.

**Fase 5 — Radar e previsão:** ingestão de sinais oficiais, timeline e score transparente; validar previsões historicamente antes de exibir probabilidades.

**Fase 6 — Integração e avaliação:** painéis que cruzem edital, banca, questões e desempenho; benchmarks, regressões e monitoramento contínuo.

## Critérios de aceite para cada fase

- Testes determinísticos automatizados e fixtures (incluindo PDFs reais publicamente disponíveis e adequados ao teste).
- Cobertura e métricas com denominadores claros; sem declarar verificação não executada.
- Proveniência recuperável por item e resultados reproduzíveis.
- Revisão de segurança, privacidade, custo, quotas e impacto antes de habilitar integrações.
- CI verde e revisão antes de merge.

## Referências de inspiração (não dependências)

- `banco-provas`: filtros, busca e estrutura de catálogo — https://github.com/olavodd42/banco-provas
- `questoesConcursos` / Questões Aqui: experiência de treino e feedback — https://github.com/rodrigoborgesmachado/questoesConcursos
- `skill-professor-concurso-publico`: estudo por questões, perfil de banca e plano — https://github.com/thalleskayke6/skill-professor-concurso-publico
- `Quest-API`: escala de catálogo e separação de serviços; avaliar apenas como referência, não assumir API gratuita nem acoplar — https://github.com/gontijogabriel/Quest-API
- `buscar-concursos`: radar de concursos, notícias e automações — https://github.com/danielnery46/buscar-concursos

Esta arquitetura é uma proposta de direção e especificação; as fases só são consideradas implementadas após código, testes, CI e revisão correspondentes.
 
### C.1 Fingerprint descritivo já implementado

O módulo \`src/radar-ai/exam-board-style-fingerprint.js\` fornece uma análise heurística e descritiva dos padrões textuais observados no corpus por banca. Ele contabiliza sinais de formato (comando negativo, referência normativa, caso contextualizado, assertivas e pergunta conceitual), tamanho da amostra e características dos enunciados/alternativas. A faixa de amostra não é confiança estatística; os sinais podem se sobrepor e não constituem previsão de cobrança. A implementação e seus limites estão documentados em \`docs/radar-ai/exam-board-style-fingerprint.md\`. Próximas evoluções devem validar os sinais em corpus representativo e usar rótulos revisados por humanos antes de orientar recomendações.


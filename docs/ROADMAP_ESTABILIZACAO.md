# Roadmap de estabilização do EditalRadar

> **Baseline:** 21/12/2026 · **Branch-base:** `main` · **Commit:** `7cbe7dac03acc40f0f4e7a10cea26e42f8209eba`
>
> **Objetivo:** estabilizar o site, PWA, aplicativo Android, Professor IA, Supabase, catálogo de questões e pipeline de publicação.

As caixas permanecem desmarcadas até existir evidência verificável da conclusão. O diagnóstico é uma fotografia do commit e dos dados consultados em 21/12/2026; revalidar o estado antes de iniciar cada fase.

## Como executar

- Uma melhoria principal por PR, com testes, revisão, documentação e uma entrada no `AI_CHANGELOG.md`.
- Usar branch própria; não repetir trabalho que já esteja nos commits recentes.
- Marcar uma tarefa como concluída somente após teste, log, relatório ou consulta reproduzível.
- Corrigir a causa raiz. Não mascarar falhas com retries indiscriminados, supressão de logs, relaxamento de RLS ou status forçados.
- Validar localmente/em ambiente descartável e em homologação antes de qualquer ação de produção.
- Migrations remotas, gravações no banco real, publicação manual de Edge Functions e releases continuam protegidas pelos gates existentes e por autorização explícita.
- Jobs `skipped` devem ser identificados como ignorados, nunca como testes aprovados.

## Prioridades

| Prioridade          | Definição                                                                                                               |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **P0 — Bloqueador** | Afeta fluxo crítico, integridade do conteúdo, autenticação ou disponibilidade; resolver antes de declarar estabilidade. |
| **P1 — Alta**       | Afeta experiência frequente, compatibilidade, segurança ou recuperação.                                                 |
| **P2 — Evolução**   | Reduz risco operacional e custo de manutenção; previne regressões futuras.                                              |

## Diagnóstico inicial — baseline a revalidar

| Área                    | Evidência observada                                                                                                                                                  | Trabalho necessário                                                                                    |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Professor IA            | Duas respostas HTTP 500 foram observadas em `radar-ai-tutor`; o `catch` externo não registrava exceção nem etapa.                                                    | Descobrir a causa raiz com telemetria sanitizada e testes por etapa.                                   |
| Paridade do backend     | A função publicada foi observada na versão 42 (atualizada em 06/12/2026), enquanto `main` continha mudanças posteriores.                                             | Comparar código publicado e versionado; reconciliar pelo workflow autorizado.                          |
| Questões oficiais órfãs | Consulta encontrou 74 registros `origin = exam_import` sem manifesto correspondente; quatro estavam publicados: 996, 999, 1000 e 1001.                               | Auditar o conjunto completo; recuperar somente com prova/gabarito conferidos e revisão real.           |
| Auditoria histórica     | Os quatro registros consultados tinham `created_by = NULL`; não foi localizado evento de aprovação correspondente para eles.                                         | Não inventar autoria nem aprovação retroativa; registrar eventual revisão atual com ator e data reais. |
| Questão do relato       | A questão 1001 (FGV, prova tipo 4, questão 100, página impressa 30) não tinha manifesto. O gabarito registrado era D, coerente com o gabarito definitivo consultado. | Preservar o gabarito até nova conferência; restabelecer trilha auditável.                              |
| Payload                 | `radar-ai-tutor`, `study-question-explanation` e `radar-ai-claim-review` liam o corpo integral antes de verificar o limite.                                          | Limitar leitura durante o consumo do stream.                                                           |
| Supabase/RLS            | As 39 tabelas do schema `public` verificadas estavam com RLS habilitado; outros avisos precisam de triagem individual.                                               | Preservar RLS e revisar policies, funções e índices com matriz de acesso.                              |
| CSP                     | A política em `vercel.json` estava em modo `Report-Only`.                                                                                                            | Medir violações e aplicar bloqueio progressivamente.                                                   |
| Governança              | A ruleset da `main` exigia checks e conversas resolvidas, mas zero aprovações obrigatórias.                                                                          | Definir revisão independente ou documentar controles compensatórios para operação solo.                |
| Documentação Android    | A versão no README não correspondia à release mais recente observada.                                                                                                | Sincronizar README, tag, APK/AAB e checksums.                                                          |

Os números acima não são garantias atuais; devem ser reconsultados antes de qualquer correção.

## Controles existentes — preservar, não refazer

- [x] CI principal com testes, qualidade estática, build web, Playwright e verificação do caminho do GitHub Pages — `.github/workflows/build.yml`.
- [x] Pré-validação remota de migrations em modo somente leitura; aplicação condicionada a execução manual — `.github/workflows/build.yml`.
- [x] Publicação de Edge Functions protegida pelo gate manual — `.github/workflows/build.yml` e `scripts/supabase-edge-function-deployment.node-test.mjs`.
- [x] Limite persistente e compartilhado do Professor IA — `supabase/functions/study-question-explanation/rate-limit.js`.
- [x] Histórico append-only de versões de questões — migration `20261220205600_study_question_version_history.sql`.
- [x] Testes RLS, isolamento entre contas e rejeição de identidade forjada — `supabase/tests/database/`.
- [x] Regressões de descarte de payload inválido na fila push, sem chamada ao FCM — `src/lib/pushQueueWorker.integration.test.js`.
- [x] Testes de navegação por teclado nas abas da Área de Estudos — `src/StudyArea.test.jsx`.
- [x] Proteções da WebView e armazenamento nativo de sessão em `android/app/src/`.

## Fase 0 — Baseline, observabilidade e reprodução

**Prioridade:** P0

### Checklist

- [ ] Registrar SHA servido pelo GitHub Pages, deployment Vercel e versão das Edge Functions críticas.
- [ ] Criar matriz de smoke tests para visitante, usuário autenticado e administrador.
- [ ] Cobrir login, logout, renovação de sessão, troca de conta e isolamento de dados.
- [ ] Cobrir catálogo, favoritos, comparação, plano de estudos, resposta de questão, Professor IA, videoaulas e notificações.
- [ ] Reproduzir a falha do Tutor com questão oficial vinculada a manifesto e questão sem manifesto, em homologação.
- [ ] Registrar `incidentId`, etapa, status, duração, commit e versão; nunca registrar token, chave, e-mail, prompt integral ou payload privado.
- [ ] Medir taxa de login, erros por endpoint, latência p50/p95, falhas de sincronização, inicialização Android e entrega push.
- [ ] Produzir artefato de baseline agregado e sem dados pessoais.

### Critérios de saída

- [ ] Todos os fluxos críticos possuem roteiro reproduzível.
- [ ] Cada execução identifica commit, ambiente, versão e resultado.
- [ ] Logs não expõem credenciais, JWTs, dados pessoais ou conteúdo de formulários.

## Fase 1 — Professor IA e paridade do backend

**Prioridade:** P0 · **Dependência:** Fase 0

### 1.1 Diagnosticar HTTP 500

- [ ] Instrumentar autenticação, rate limit, tentativa, leitura da questão, direitos/proveniência, manifesto, gabarito, contexto, chamada Gemini, validação e persistência.
- [ ] Gerar `incidentId` em erros inesperados e registrar somente etapa, classe/código sanitizado, status do provedor e duração.
- [ ] Manter resposta externa genérica, incluindo referência do incidente; nunca devolver stack trace ou mensagem interna do banco.
- [ ] Diferenciar questão inelegível, tentativa ausente, proveniência incompleta, limite, banco indisponível, timeout, HTTP 429/5xx, JSON inválido e falha de persistência.
- [ ] Adicionar testes com Supabase/Gemini simulados para sucesso e falha em cada etapa.
- [ ] Confirmar que erro ao persistir candidata não libera resposta parcial nem duplica registros em retry.

### 1.2 Limitar requisições

- [ ] Aplicar leitor limitado durante o consumo de `Request.body` em `radar-ai-tutor`.
- [ ] Aplicar o mesmo padrão em `study-question-explanation` e `radar-ai-claim-review`.
- [ ] Testar corpo acima do limite com e sem `Content-Length`, stream abortado, JSON inválido e corpo truncado.
- [ ] Confirmar retorno 413/400 e nenhuma consulta/gravação antes de rejeitar a requisição.

### 1.3 Reconciliar código publicado

- [ ] Comparar fontes versionadas, configuração `verify_jwt`, versão publicada e commit da `main`.
- [ ] Identificar causa do drift e registrar funções/arquivos divergentes.
- [ ] Homologar em projeto descartável: autenticação, rate limit, proveniência, validação e persistência.
- [ ] Fazer a lista de funções versionadas/publicadas ser validada automaticamente.
- [ ] Publicar somente pelo workflow manual autorizado, após preflight e gates aprovados.
- [ ] Conferir a versão após deploy e executar smoke tests sem gravações de usuário.

### 1.4 UX de erro

- [ ] Mapear estados para sessão expirada, tentativa obrigatória, questão inelegível, limite temporário, IA indisponível e resposta bloqueada.
- [ ] Preservar a dúvida digitada em falhas recuperáveis.
- [ ] Oferecer retry com backoff somente em 429/503/timeouts; não repetir gravações automaticamente.
- [ ] Exibir `incidentId` e ação para copiá-lo.
- [ ] Testar acessibilidade, foco, teclado e telas pequenas no site e Android.

### Critérios de saída

- [ ] Ausência de manifesto resulta em bloqueio controlado (ex.: 409), não em 500.
- [ ] Questão íntegra com tentativa registrada completa o fluxo em homologação.
- [ ] Falhas simuladas retornam status esperado e geram logs sanitizados.
- [ ] Versão publicada corresponde ao commit homologado e ao inventário versionado.

## Fase 2 — Integridade e recuperação de questões oficiais

**Prioridade:** P0 · **Dependência:** Fase 1 para validar o Tutor

### 2.1 Inventário

- [ ] Ampliar `scripts/audit-official-question-import-orphans.mjs` para incluir questões publicadas/não publicadas, respostas, manifestos, eventos e histórico.
- [ ] Gerar snapshots somente leitura antes de remediação.
- [ ] Incluir ID, origem, status, publicação, banca, concurso, ano, hash, página, número, URL, fingerprint, gabarito e justificativa.
- [ ] Comparar cada registro com PDF/caderno exato; não associar por similaridade de texto ou metadado isolado.
- [ ] Classificar correspondência comprovada, ambiguidade, ausência de fonte, hash/página/número divergente, gabarito ausente e direitos pendentes.
- [ ] Identificar itens que devem ficar bloqueados para tutoria até revisão; não executar mudança de produção nesta etapa.

### 2.2 Recuperar IDs 996, 999, 1000 e 1001

- [ ] Conferir enunciado e todas as alternativas com a página original do PDF.
- [ ] Conferir gabarito com a versão definitiva e caderno correto.
- [ ] Verificar URLs, SHA-256, página, número, banca, concurso, ano, titularidade e restrições.
- [ ] Preservar gabaritos corretos; não alterar resposta por inferência.
- [ ] Não inventar `created_by`, `reviewed_by`, data ou evento histórico.
- [ ] Criar fluxo de recuperação para órfã: snapshot imutável, manifesto com identidade completa e retorno à fila de aprovação.
- [ ] Exigir revisão por administrador real, registrando ator, hora e justificativa atuais.
- [ ] Manter o registro bloqueado até conclusão formal da conferência.

### 2.3 Impedir recorrência

- [ ] Exigir manifesto publicado correspondente para questão `origin = exam_import` publicada.
- [ ] Validar hash, página, número, banca, concurso, ano, URL, enunciado, alternativas e gabarito.
- [ ] Exigir evento append-only de aprovação correspondente ao conteúdo exato.
- [ ] Tornar consumo da aprovação e publicação atômicos, idempotentes e protegidos contra replay.
- [ ] Fazer o adaptador do Tutor falhar fechado diante de qualquer divergência.
- [ ] Exibir órfãs publicadas e não publicadas na fila administrativa.

### 2.4 Testes de integridade

- [ ] PgTAP: publicação sem manifesto.
- [ ] PgTAP: manifesto de outra questão.
- [ ] PgTAP: hash, página, número, URL, banca, concurso ou ano divergente.
- [ ] PgTAP: enunciado, alternativas ou gabarito divergentes.
- [ ] PgTAP: aprovação ausente, antiga, consumida ou de outro ator.
- [ ] PgTAP: recuperação válida, snapshot imutável e responsável real.
- [ ] E2E do Tutor: questão íntegra e questão bloqueada por proveniência.

### Critérios de saída

- [ ] Zero questões oficiais publicadas sem manifesto e aprovação correspondentes ao conteúdo.
- [ ] Órfãs restantes possuem motivo, bloqueio e próximo responsável registrados.
- [ ] Nenhum conteúdo/gabarito foi alterado sem confronto com PDF e gabarito definitivo.
- [ ] Constraints/RPCs e pgTAP impedem publicação inválida mesmo com frontend contornado.

## Fase 3 — Site e PWA

**Prioridade:** P1

### Checklist funcional

- [ ] Playwright: visitante pesquisa, filtra, consulta detalhes e abre fonte oficial.
- [ ] Playwright: login, logout, sessão expirada, retorno OAuth e recuperação.
- [ ] Testar favoritos e preferências sincronizados.
- [ ] Testar plano: criar, editar, concluir, recarregar, trocar conta e restaurar.
- [ ] Testar questões: responder, corrigir, persistir tentativa e abrir Tutor.
- [ ] Testar notificações: permissões, histórico, leitura, limpeza e sincronização.
- [ ] Garantir deep link e refresh no GitHub Pages com base `/AprovaTrilha/`.
- [ ] Garantir estados de carregamento, vazio, sucesso, erro e retry em telas que consomem API.
- [ ] Não apresentar lista vazia como resultado válido quando a consulta falhar.

### Checklist PWA/offline

- [ ] Testar instalação no Chrome/Edge e instruções equivalentes para Safari.
- [ ] Testar primeiro acesso online e abertura offline posterior.
- [ ] Testar cache incompleto, falha no precache, cache antigo e atualização.
- [ ] Confirmar que a nova versão substitui a antiga somente após o precache necessário.
- [ ] Não mascarar erros de autenticação/sincronização como conteúdo offline atualizado.
- [ ] Testar retorno da rede sem duplicar gravações.

### Checklist visual/acessibilidade

- [ ] Testar celular, tablet, desktop, zoom e modo claro/escuro.
- [ ] Testar teclado, foco visível, leitores de tela, tabs, diálogos e formulários.
- [ ] Garantir conteúdo crítico acessível em telas pequenas.

### Critérios de saída

- [ ] Jornadas críticas passam em Playwright no build de produção.
- [ ] Deep links, refresh e assets funcionam no GitHub Pages.
- [ ] PWA abre offline após instalação e atualiza sem corromper cache.
- [ ] Trocar de usuário não revela dados da conta anterior.

## Fase 4 — Aplicativo Android

**Prioridade:** P1

### Checklist instalação/sessão

- [ ] Testar instalação limpa e atualização sobre versão anterior assinada.
- [ ] Testar login, restauração de sessão, refresh, logout e troca de conta.
- [ ] Confirmar armazenamento criptografado com Android Keystore/AES-GCM.
- [ ] Testar limpeza de sessão ao sair e trocar usuário.
- [ ] Testar retomada após Activity recriada, processo morto, rotação e background.

### Checklist WebView/navegação

- [ ] Testar origens confiáveis, redirecionamentos, links externos e bloqueio de esquemas perigosos.
- [ ] Testar TLS inválido, falha HTTP, renderizador encerrado e recuperação da WebView.
- [ ] Confirmar bridge restrita à origem confiável e aos callbacks previstos.
- [ ] Testar deep links de push em primeiro plano, segundo plano e app encerrado.

### Checklist notificações/estudos

- [ ] Testar permissão de notificação concedida, negada e alterada nas configurações.
- [ ] Testar registro, rotação e remoção de token FCM.
- [ ] Testar push duplicado, inválido, expirado e destino desconhecido.
- [ ] Testar videoaulas com timeout, vídeo removido, retorno e nova tentativa.
- [ ] Testar questões, progresso e Professor IA no Android.

### Checklist release

- [ ] Testar Android 10, Android 15 e versão mínima declarada no Gradle.
- [ ] Rodar testes unitários, instrumentados, lint e build release.
- [ ] Validar versionCode/versionName monotônicos.
- [ ] Confirmar assinatura permanente e compatibilidade de atualização.
- [ ] Gerar APK/AAB e SHA-256; verificar correspondência entre artefatos e checksums.
- [ ] Sincronizar README, release e artefatos na mesma versão.
- [ ] Fazer smoke test em aparelho físico antes de declarar release estável.

### Critérios de saída

- [ ] Instalação limpa e atualização passam em todos os níveis suportados.
- [ ] Sessão, WebView, bridge, push e deep links passam após cold start e retomada.
- [ ] APK/AAB possuem assinatura esperada.
- [ ] Artefatos, checksums, tags e documentação indicam a mesma release.

## Fase 5 — Supabase, segurança e governança

**Prioridade:** P1/P2

### Checklist banco/RLS/RPC

- [ ] Triar cada alerta do Supabase Advisor individualmente.
- [ ] Para cada tabela sem policy, verificar grants, consumidores e intenção backend-only; não criar policy genérica.
- [ ] Revisar funções `SECURITY DEFINER`: necessidade, `search_path` fixo, privilégios mínimos e validação de papel/identidade.
- [ ] Testar acesso anon, authenticated, admin e service role.
- [ ] Revisar views/RPCs que usam service role e repetem explicitamente regras de autorização.
- [ ] Revisar policies duplicadas e otimizações de claims sem ampliar acesso.
- [ ] Avaliar FKs sem índice e índices pouco utilizados com planos de consulta; não excluir em lote.
- [ ] Confirmar que tabelas operacionais e diagnósticos não são legíveis diretamente pelo cliente.
- [ ] Manter testes pgTAP de isolamento e RLS como gates.

### Checklist Auth/segredos

- [ ] Avaliar e habilitar proteção contra senhas comprometidas no Supabase Auth.
- [ ] Testar cadastro, login, recuperação de senha, OAuth Google e expiração/renovação.
- [ ] Usar `app_metadata.role` para autorização administrativa; nunca confiar em `user_metadata`.
- [ ] Revisar rotação e escopo de secrets GitHub, Supabase, Google e Firebase.
- [ ] Garantir permissões mínimas dos workflows e `persist-credentials: false` quando aplicável.

### Checklist CSP/branch protection

- [ ] Coletar violações CSP e classificar origens necessárias.
- [ ] Aplicar CSP em etapas, testando login, vídeo, OAuth e recursos externos.
- [ ] Definir aprovações obrigatórias e revisores da `main`, quando houver mantenedores independentes.
- [ ] Se a operação solo permanecer com zero aprovações, documentar o risco e controles compensatórios.
- [ ] Confirmar regras de Environments para tarefas sensíveis; workflow não cria aprovação obrigatória nem impede auto-review sozinho.

### Critérios de saída

- [ ] Alertas críticos/altos corrigidos ou com exceção formal, responsável e prazo.
- [ ] Matriz RLS/grants/RPC testada.
- [ ] CSP aplicada sem quebrar fluxos legítimos.
- [ ] Política de revisão e regras de Environment verificáveis no GitHub.

## Fase 6 — Catálogo, ingestão, vídeos, push e automações

**Prioridade:** P2

### Checklist catálogo/fontes

- [ ] Testar fonte indisponível, mudança HTML/PDF, redirecionamento e URL não confiável.
- [ ] Deduplicar primeira linha de base com fonte recém-cadastrada e distinguir `source_baseline` de alteração real (PR #815).
- [ ] Manter datas, vagas e inscrições incertas como pendentes.
- [ ] Testar duplicidade, retificação ambígua e correspondência incompleta de cargo/órgão.
- [ ] Atualizar automaticamente apenas campos objetivos comprovados.

### Checklist ingestão de questões

- [ ] Testar PDF corrompido, protegido, digitalizado, OCR e páginas faltantes.
- [ ] Testar cadernos diferentes e gabarito preliminar versus definitivo.
- [ ] Testar figuras, tabelas, fórmulas e elementos visuais.
- [ ] Validar a prova PGE/AL 2008 com o formato múltipla escolha e gabarito definitivo de 100 itens; conferir cobertura e todas as páginas visualmente (PR #814).
- [ ] Manter baixa confiança, OCR divergente e falta de evidência em revisão humana.
- [ ] Verificar direitos, licença, atribuição e restrições antes de reutilizar conteúdo.
- [ ] Decidir se questões `ai_generated` publicadas também precisam de histórico imutável e cobrir a regra escolhida com trigger/pgTAP.

### Checklist vídeos/push

- [ ] Testar vídeo removido, timeout, indisponibilidade e retomada.
- [ ] Testar troca de conta e cancelamento de operações ao sair da tela.
- [ ] Preservar testes existentes de payload inválido na fila push.
- [ ] Ampliar somente lacunas comprovadas: retry controlado, idempotência, token revogado, expiração e falha parcial.
- [ ] Confirmar que mensagens inválidas são arquivadas sem chamada ao FCM.
- [ ] Evitar logs com token ou conteúdo privado da notificação.

### Checklist automações

- [ ] Verificar idempotência em reexecuções e concorrência.
- [ ] Verificar limites de execução, orçamento e consumo de IA.
- [ ] Testar cancelamento, retomada e rate limit.
- [ ] Impedir publicação quando validação/proveniência for inconclusiva.
- [ ] Reconciliar contagens de itens processados, rejeitados, pendentes e publicados.

### Critérios de saída

- [ ] Automações têm estados finais/recuperáveis documentados.
- [ ] Fonte incerta, questão sem direitos ou gabarito não definitivo não é publicada.
- [ ] Reexecução não duplica registros nem publica parcialmente.
- [ ] Falhas de fornecedor são recuperáveis e observáveis.

## Fase 7 — CI/CD, releases, documentação e recuperação

**Prioridade:** P1/P2

### Checklist pipeline

- [ ] Manter testes, qualidade, build web, Playwright, CodeQL, pgTAP e testes Android como gates.
- [ ] Evitar deploy desnecessário em alterações só de documentação.
- [ ] Verificar que Pages e Vercel publicam o SHA esperado.
- [ ] Exigir dry-run/preflight remoto; aplicar migrations somente no fluxo manual autorizado.
- [ ] Publicar Edge Functions somente após migrations/gates, pelo workflow previsto.
- [ ] Diferenciar jobs aprovados de jobs `skipped`; skipped não é teste executado.
- [ ] Preservar artefatos Playwright, Android e relatórios de testes.

### Checklist releases/rollback

- [ ] Definir versão estável e estratégia de versionamento web/Android.
- [ ] Validar APK/AAB, checksums, assinatura, tag e notas da release.
- [ ] Conferir domínio, Pages, Vercel e status dos deployments após publicar.
- [ ] Definir rollback de frontend sem rollback automático do banco.
- [ ] Documentar migrations compatíveis e plano de restauração.
- [ ] Documentar recuperação de Edge Function para versão conhecida.
- [ ] Ensaiar rollback em homologação.

### Checklist documentação/suporte

- [ ] Alinhar README, `android/README.md`, `ANDROID_SIGNING.md`, tags e notas da release.
- [ ] Documentar variáveis, secrets, Environments e responsáveis sem expor valores.
- [ ] Criar runbooks para Auth, Tutor IA, Supabase, Pages/Vercel, Android e FCM.
- [ ] Documentar consulta de logs por `incidentId`.
- [ ] Documentar coleta de diagnóstico Android sem dados pessoais.
- [ ] Validar links de download e instalação.

### Critérios de saída

- [ ] CI impede promoção insegura e identifica jobs ignorados.
- [ ] Release identifica commit e artefatos.
- [ ] Rollback ensaiado em homologação.
- [ ] Runbooks permitem diagnóstico sem depender de memória informal.

## Definição de estabilidade — checklist final de aceite

### Site/PWA

- [ ] Jornadas críticas E2E passam em duas execuções consecutivas.
- [ ] Login, logout, troca de conta e isolamento passam em navegador real.
- [ ] Deep links e refresh funcionam no domínio publicado.
- [ ] Instalação/atualização PWA passam; conteúdo offline não é apresentado como atualizado quando está desatualizado.

### Android

- [ ] Instalação limpa e atualização passam na matriz suportada.
- [ ] Smoke test de login, estudos, vídeo, push e retomada passa.
- [ ] APK/AAB publicados têm assinatura e checksums verificados.

### Tutor/questões

- [ ] Falhas inesperadas do Professor IA geram `incidentId` e diagnóstico sanitizado.
- [ ] Questões oficiais publicadas têm manifesto, gabarito e aprovação correspondentes.
- [ ] Questões inelegíveis retornam bloqueio controlado, sem geração sem fonte.
- [ ] Fluxo completo do Professor IA passa em homologação com questão íntegra.

### Backend/operação

- [ ] Migrations locais/remotas sincronizadas.
- [ ] Testes RLS, pgTAP e isolamento passam.
- [ ] Não há alerta crítico/alto sem correção ou exceção formal.
- [ ] Procedimentos de backup, retenção e recuperação foram verificados conforme o plano contratado.
- [ ] CI, CodeQL, build web, Android e smoke tests passam.
- [ ] SHA de Pages, Vercel, Android e Edge Functions é conhecido.
- [ ] Não houve status forçado para contornar gate.
- [ ] Runbooks de incidente e rollback estão publicados.

## Checklist obrigatório para cada PR

Copiar para a descrição da PR. Marcar somente itens comprovados.

- [ ] **Diagnóstico:** causa raiz ou necessidade demonstrada por evidência.
- [ ] **Escopo:** uma melhoria principal; sem refazer trabalho recente.
- [ ] **Compatibilidade:** web, PWA, Android, contratos e acessibilidade avaliados.
- [ ] **Testes:** sucesso, falha e edge cases cobertos.
- [ ] **Banco:** migrations/RLS testadas em ambiente descartável; sem gravação de produção sem autorização.
- [ ] **Segurança:** segredos, permissões, logs e dados pessoais revisados.
- [ ] **Qualidade:** formatador, lint, análise estática e build aprovados.
- [ ] **CI:** workflows exigidos concluídos; jobs `skipped` descritos separadamente.
- [ ] **Revisão:** diff e impacto revisados; limitações registradas.
- [ ] **Documentação:** README/runbook/AI_CHANGELOG atualizados quando aplicável.
- [ ] **Produção:** deploy, migration ou release somente conforme gates e autorização.
- [ ] **Merge:** não mesclar sem autorização explícita quando exigida pelo responsável do projeto.

## Ordem recomendada de entregas

Uma PR por item, na ordem:

1. [ ] **P0 — Tutor:** instrumentação sanitizada e reprodução determinística do HTTP 500.
2. [ ] **P0 — Payload:** leitura limitada de corpo nas três Edge Functions e testes.
3. [ ] **P0 — Integridade:** inventário completo dos 74 órfãos, com números revalidados.
4. [ ] **P0 — Recuperação:** fluxo auditável para órfãs, sem aprovação retroativa ou publicação automática.
5. [ ] **P0 — Banco:** constraints/RPCs e pgTAP impedindo questão publicada sem manifesto/aprovação exatos.
6. [ ] **P0 — Backend:** reconciliar versão publicada do Tutor com código homologado da `main`, via release manual.
7. [ ] **P1 — UX:** estados de erro e retry seguro no site e Android.
8. [ ] **P1 — Web/PWA:** jornadas completas, atualização, offline e deep links.
9. [ ] **P1 — Android:** matriz de instalação, sessão, WebView, vídeo, push e atualização.
10. [ ] **P1 — Segurança:** triagem RLS/RPC/Advisor, Auth, CSP e branch protection.
11. [ ] **P2 — Operação:** idempotência, recuperação de automações, reconciliação de filas e runbooks.
12. [ ] **P2 — Release:** sincronizar documentação, artefatos, rollback e suporte.

## Registro de progresso

Atualizar após cada PR integrada. Não marcar fases completas por inferência.

| Data       | PR/commit | Fase     | Entrega                                  | Evidência                              | Estado                      |
| ---------- | --------- | -------- | ---------------------------------------- | -------------------------------------- | --------------------------- |
| 21/12/2026 | `7cbe7da` | Baseline | Diagnóstico inicial e backlog priorizado | Código, CI e consultas somente leitura | Registrado; tarefas abertas |

**Regra final:** estabilidade é comportamento comprovado sob falhas normais e adversas, não apenas uma build verde. Este documento não autoriza, por si só, migrations, gravações de dados ou publicações em produção.

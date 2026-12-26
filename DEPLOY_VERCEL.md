# Vercel como hospedagem alternativa do EditalRadar

O repositório continua sendo o GitHub (`dagamavasco170-lang/editalradar`). **A produção principal definida pelo workflow atual é o GitHub Pages**: `.github/workflows/build.yml` compila, publica e testa `https://dagamavasco170-lang.github.io/editalradar/`. A Vercel é uma hospedagem secundária opcional. A configuração do projeto desabilita deploys Git automáticos somente para a branch `main`; previews de Pull Requests continuam disponíveis. A produção Vercel é atualizada automaticamente pelo fluxo protegido descrito abaixo após pushes de alterações web na `main`; o acionamento manual continua disponível como contingência. O GitHub Pages permanece independente: um push na `main` só o publica depois dos testes e de um preflight do Supabase sem migrations pendentes.

Não altere o `Site URL` do Supabase nem os retornos OAuth para a Vercel enquanto o GitHub Pages continuar sendo o endereço canônico. Para migrar a produção para a Vercel, faça uma mudança coordenada e valide autenticação, links de retorno, Service Worker e versão publicada antes de trocar o endereço principal.

## 1. Importar o repositório

1. Entre em https://vercel.com/signup e crie/acesse uma conta.
2. Escolha continuar com GitHub e autorize a Vercel a acessar o repositório `dagamavasco170-lang/editalradar`.
3. No painel, clique em **Add New → Project** (ou **New Project**).
4. Encontre `editalradar` na lista e clique em **Import**.
5. Configure:
   - Project Name: `editalradar` (se estiver disponível; caso contrário, escolha `editalradar-app` ou outro nome livre).
   - Framework Preset: **Vite**.
   - Root Directory: `./`.
   - Build Command: `npm run build`.
   - Output Directory: `dist`.
6. Em **Environment Variables**, cadastre os mesmos valores já usados no GitHub:
   - `VITE_SUPABASE_URL`: Project URL do seu projeto Supabase.
   - `VITE_SUPABASE_PUBLISHABLE_KEY`: Publishable key do Supabase.
     Selecione Production, Preview e Development para as duas variáveis.
7. Clique em **Deploy**.

A Vercel atribui um endereço gratuito terminado em `.vercel.app`. O endereço exato depende da disponibilidade do nome escolhido na sua conta; não considere `editalradar.vercel.app` garantido até a Vercel aceitá-lo.

## 2. Configurar a autenticação no Supabase

A configuração abaixo só deve ser aplicada durante uma migração intencional da origem canônica para a Vercel. Enquanto o GitHub Pages for a produção principal, mantenha o `Site URL` atual no domínio canônico e adicione a Vercel apenas como URL de retorno permitida, caso precise testar o login.

Depois que a Vercel mostrar o domínio de produção (por exemplo, `https://editalradar.vercel.app`):

1. No Supabase, abra **Authentication → URL Configuration**.
2. Defina **Site URL** como o domínio principal da Vercel, com barra final.
3. Em **Redirect URLs**, adicione o domínio da Vercel, por exemplo `https://editalradar.vercel.app/`.
4. Mantenha também o endereço antigo do GitHub Pages na lista se quiser continuar aceitando retornos pelo site antigo.

## 3. Atualizar o login Google

No Google Cloud Console → Google Auth Platform → Clients → seu cliente Web:

- Em **Authorized JavaScript origins**, adicione a origem da Vercel, por exemplo `https://editalradar.vercel.app`.
- Mantenha a origem do GitHub Pages se o site antigo continuará em uso.
- **Authorized redirect URI não muda**: continua sendo o callback do Supabase, `https://xrdtqbatynoofkjtjgeq.supabase.co/auth/v1/callback`.

O Client Secret continua apenas no Supabase, nunca na Vercel como variável pública, no GitHub ou no código.

## 4. Como ficam os endereços

- GitHub Pages: endereço canônico de produção, com o caminho `/editalradar/`.
- Vercel: endereço secundário opcional, na raiz do domínio.
- GitHub: continua sendo o repositório e o histórico de código.

O projeto detecta o ambiente de build: mantém `/editalradar/` no GitHub Pages e usa `/` na Vercel. O arquivo `vercel.json` encaminha rotas do aplicativo para o React.

## 5. Publicação automática e protegida na Vercel

A branch `main` não inicia deploy Git direto na Vercel. Isso é intencional: pushes com alterações web relevantes disparam o workflow `Automatic Vercel production release`, que constrói, testa e promove um deployment staged após os gates. Os previews de Pull Requests continuam habilitados.

### Proteger o ambiente de produção

No GitHub, mantenha o ambiente `vercel-production` restrito à branch `main`. Para que as publicações ocorram sem intervenção, não configure **Required reviewers** nesse ambiente: uma aprovação obrigatória pausa o job antes de acessar as credenciais e impede a atualização automática. O controle de segurança da publicação permanece nos gates do workflow, na branch protegida e na validação de atualidade do commit antes da promoção.

### Autenticação Vercel via GitHub OIDC

O workflow usa a Action oficial `vercel/authenticate-cli-action`, fixada no commit `1d60c0e74a487523ecfe0345df7d8045e187d70a`. Ela troca o token OIDC emitido pelo GitHub por um token Vercel de curta duração. Não é necessário armazenar `VERCEL_TOKEN`, `VERCEL_ORG_ID` ou `VERCEL_PROJECT_ID` nos secrets/variables do GitHub: a equipe e o projeto são identificados no workflow, e a Action injeta o token temporário e o ID da equipe.

**Configuração única na equipe Vercel:** crie uma política Vercel CLI OIDC em [Settings → Build and Deployment → OIDC Policies](https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fsettings%2Fbuild-and-deployment%23oidc-cli-policies&title=OIDC+Policies). Restrinja a política a:

- Emissor: `https://token.actions.githubusercontent.com`.
- Audience: `https://github.com/dagamavasco170-lang` (audience padrão do GitHub Actions para esta organização).
- Repositório: `dagamavasco170-lang/editalradar`.
- Branch: `refs/heads/main`.
- Workflow: `dagamavasco170-lang/editalradar/.github/workflows/vercel-production-release.yml@refs/heads/main`.
- Projeto: somente `prj_zL9jS7T8Ohal0SMglycjbLAlpoMl` (`editalradar`).
- Comandos: `env pull (production)`, `deploy` e `promote`.
- Validade do token: até 1 hora. O workflow emite o token imediatamente antes dos comandos Vercel e renova-o em um job separado antes da promoção.

Também é possível criar a política em um terminal já autenticado na equipe Vercel:

```bash
vercel oidc-policies create --app vercel-cli --name editalradar-main-production \
  --issuer https://token.actions.githubusercontent.com \
  --claim aud=https://github.com/dagamavasco170-lang \
  --claim repository=dagamavasco170-lang/editalradar \
  --claim ref=refs/heads/main \
  --claim workflow_ref=dagamavasco170-lang/editalradar/.github/workflows/vercel-production-release.yml@refs/heads/main \
  --command "env pull (production)" --command deploy --command promote \
  --project prj_zL9jS7T8Ohal0SMglycjbLAlpoMl
```

O comando cria a política no time Vercel selecionado no CLI. A duração do token deve ser ajustada na tela da política; o comando CLI não configura esse campo. A política precisa estar criada antes da publicação automática: sem uma correspondência exata de issuer/claims/projeto/comandos, o job falha antes de criar um deployment. O job de testes Playwright é separado e não tem permissão para emitir tokens OIDC. A validade recomendada de 1 hora cobre `vercel pull`, build e upload do deployment staged; o token não é disponibilizado à suíte Playwright.

Mantenha apenas uma política compatível com esse repositório/workflow. Se já houver outra política que também corresponda, identifique o ID da política desejada com `vercel oidc-policies list --app vercel-cli` e adicione o input opcional `policy` com esse ID aos dois passos da Action no workflow.

Mantenha `SUPABASE_ACCESS_TOKEN` e `SUPABASE_DB_PASSWORD` como secrets do repositório. O preflight do Supabase usa essas credenciais somente para leitura.

### Publicação automática e contingência manual

Após um merge na `main`, alterações em `src/`, `public/`, configurações de build, dependências e nos próprios arquivos do fluxo Vercel acionam automaticamente o workflow. Alterações somente Android, documentação ou backend não geram um deployment web desnecessário.

O workflow executa testes automatizados, validação estática, build e testes de navegador. Depois consulta o histórico do Supabase e executa somente `supabase db push --dry-run`. Migrations pendentes, estado remoto desconhecido ou qualquer verificação reprovada bloqueiam a publicação. Esse workflow nunca aplica migrations nem publica Edge Functions.

Como contingência para repetir uma publicação, abra **Actions → Automatic Vercel production release → Run workflow**, selecione a branch `main` e escolha `deploy` na confirmação. O padrão é `no` e não inicia a publicação.

### Promoção segura

Quando os gates passam, a Vercel cria primeiro um deployment de produção sem associar os domínios (`--skip-domain`). O upload usa `--no-wait` para devolver imediatamente a URL staged, sem deixar o job do GitHub preso à espera interna do CLI. O job seguinte abre a URL com Chromium/Playwright, aguarda o carregamento dos módulos JavaScript e confere no DOM o atributo `data-app-commit` correspondente ao SHA esperado antes de iniciar a suíte Playwright completa. Essa checagem ocorre no DOM executado: o atributo é definido por `src/main.jsx` e não existe no HTML bruto recebido por `curl`. A sondagem tem limite global de cinco minutos, tentativas limitadas e fecha o navegador ao terminar, inclusive em caso de erro. A suíte valida então o SHA, as rotas, os assets e o comportamento do aplicativo nesse deployment isolado. O build injeta explicitamente o SHA do GitHub para que a verificação de versão seja determinística.

Somente após o teste passar e a branch `main` continuar no mesmo commit, o workflow promove o deployment validado para os domínios de produção. Execuções de commits distintos usam grupos de concorrência separados para que um upload antigo travado não bloqueie a versão nova; a revalidação do SHA de `main` impede que uma execução obsoleta promova seu deployment. Assim, uma falha de validação ou uma execução obsoleta não substitui a versão atualmente publicada.

Sem uma política OIDC Vercel que corresponda ao repositório, workflow, branch `main` e projeto, a autenticação falha antes de iniciar o deploy. Se o ambiente `vercel-production` tiver aprovação obrigatória configurada, o GitHub aguardará essa aprovação antes do job; ela deve permanecer desativada para o fluxo totalmente automático.

## 6. Plano gratuito

A Vercel Hobby é gratuita para projetos pessoais e não comerciais e tem limites mensais de uso. Confira as condições atuais antes de usar o serviço para uma atividade comercial: https://vercel.com/docs/plans/hobby

## 7. Teste após a publicação

1. Abra o novo endereço `.vercel.app`.
2. Confirme se a página inicial carrega e se os arquivos de estilo funcionam.
3. Faça login com Google.
4. Salve um favorito e uma tarefa de estudo.
5. Abra a mesma conta em outro navegador/aparelho e confirme se os dados aparecem.

Documentação oficial:

- https://vercel.com/docs/git
- https://vercel.com/docs/frameworks/frontend/vite
- https://vercel.com/docs/plans/hobby

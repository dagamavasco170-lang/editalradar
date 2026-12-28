# Consolidação Android em Jetpack Compose

Este documento acompanha a migração progressiva das telas do aplicativo para interfaces nativas. A referência de implementação é o código Android em `android/app/src/main`; o frontend web permanece responsável pela experiência no navegador.

## Estado desta entrega

A aba **Foco** da Área de Estudos abre uma tela Jetpack Compose no Android, mantendo a versão React no site. O cronômetro oferece:

- Ciclos de 25 minutos (foco) e 50 minutos (foco profundo).
- Início, pausa, retomada e reinício.
- Indicador circular e tempo restante exposto à árvore de acessibilidade.
- Contagem de sessões concluídas separada por conta/perfil local.
- Persistência de duração, tempo restante e prazo absoluto em SharedPreferences.
- Recuperação do cronômetro após fechar/reabrir o app, além de restauração da rota Compose em recriação da Activity.
- Retorno à aba Visão geral ao sair da tela nativa.

O contador usa um prazo absoluto em vez de acumular ticks. Assim, atrasos do scheduler ou a suspensão do processo não fazem o relógio avançar mais devagar que o tempo real. A correção de uma sessão expirada é registrada uma única vez.

## Fronteira atual entre Compose e WebView

O Foco agora tem UI totalmente Compose. A Activity ainda mantém a WebView oficial anexada por trás do conteúdo nativo porque outros fluxos de estudo continuam usando a ponte autenticada existente. Essa dependência não é usada pelo estado do cronômetro.

Os repositórios `WebViewStudyQuestionRepository` e `WebViewStudyVideoLessonsRepository` ainda delegam operações ao cliente web para reutilizar a sessão Supabase. O player oficial do YouTube também usa sua própria WebView, por depender do player/código oficial de incorporação. Essas áreas não foram alteradas nesta entrega.

## Testes

A entrega adiciona testes unitários do reducer/relógio e testes instrumentados da tela Compose, controles, persistência separada por conta, retomada de sessão e navegação de retorno. A suíte web também valida o contrato entre a aba Foco e a rota Android nativa.

## Regra de evolução

Migrar uma interação Android por vez, priorizando fluxos completos que ainda renderizam no frontend web. Ao substituir uma tela, manter os contratos funcionais e a experiência de navegador independente; não remover adaptadores WebView enquanto ainda houver dependências legítimas em uso. Toda migração precisa de testes Compose instrumentados e verificação de acessibilidade, estado salvo, navegação e comportamento sem conexão antes de ser considerada concluída.

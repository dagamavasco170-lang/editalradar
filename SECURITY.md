# Política de segurança

## Versões suportadas

O EditalRadar é publicado de forma contínua a partir da branch `main`. Somente a
versão atualmente implantada recebe correções de segurança; não há versões
antigas mantidas em paralelo.

## Como reportar uma vulnerabilidade

Use o **relato privado de vulnerabilidades do GitHub**: na aba **Security** do
repositório, escolha **Report a vulnerability**. Não abra uma issue pública nem
publique detalhes de exploração antes da correção.

Inclua, se possível:

- descrição do problema e do impacto esperado;
- passos para reproduzir (URL, requisição ou arquivo envolvido);
- versão/commit (`data-app-commit` no elemento `<html>` da página) e navegador ou dispositivo.

## O que esperar

- confirmação de recebimento em até 5 dias úteis;
- avaliação e, se confirmada, um plano de correção informado no próprio relato;
- crédito pela descoberta, se você desejar, depois que a correção for publicada.

## Escopo

Dentro do escopo: o aplicativo web, o aplicativo Android, as Edge Functions e as
migrations do Supabase, e os workflows de automação deste repositório.

Fora do escopo: falhas em serviços de terceiros (Supabase, Vercel, GitHub, Google)
que não dependam de configuração deste projeto, e ataques que exijam acesso físico
ao dispositivo ou credenciais já comprometidas.

## Segredos

Nunca inclua chaves, tokens ou `service_role` em issues, PRs ou relatos. Se um
segredo for exposto por engano, avise pelo relato privado para que ele seja revogado.

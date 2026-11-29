# Auditor de integridade de questões — arquitetura cloud-only

## Requisitos fixos

- Todo processamento e automação do EditalRadar deve acontecer na nuvem.
- Não usar ferramentas que exijam instalação ou execução no computador do usuário.
- Não usar Ollama ou modelos locais.
- Não contratar APIs, habilitar serviços pagos ou exceder franquias sem aprovação.
- Priorizar serviços open source hospedados pelo próprio CI e serviços cloud gratuitos com limites claros.
- Nenhuma auditoria altera automaticamente questões em produção; propostas exigem revisão/aprovação.

## Arquitetura em camadas

1. **Integridade determinística:** hash, allowlist de fontes, comparação exata de prompt/opções, estrutura e validações de campos. Node.js no CI.
2. **Extração cloud:** comparar extração de texto e layout com fontes oficiais. Ferramentas hospedadas no runner do GitHub só dentro das franquias do plano e com limites de tempo, tamanho e páginas.
3. **Validação independente:** quando a comparação aponta divergência, usar uma segunda extração/pipeline hospedada no CI ou serviço cloud gratuito aprovado. Não assumir que duas extrações correlacionadas confirmam o texto.
4. **Avaliação semântica:** opcional e posterior; qualquer modelo/API deve ter custo, limites, privacidade e licença avaliados antes da integração. Sem chamadas pagas por padrão.
5. **Gabarito oficial:** validar contra gabarito preliminar/definitivo, retificações, anuladas e recursos, mantendo fonte, data e versão.
6. **Explicações:** avaliar afirmações e vínculo com a fonte/gabarito separadamente da integridade do enunciado.
7. **Benchmark/regressão:** fixtures limpas e mutações (negação, números, palavras, alternativas, truncamento e espaços) executadas no CI; cada defeito real confirmado vira teste de regressão.
8. **Revisão humana:** divergências, baixa confiança, fonte indisponível ou ambígua ficam em fila; sem correção silenciosa.
9. **Relatório:** separar questões, campos, documentos, divergências, cobertura realmente verificada e revisão manual. Hash comprova identidade do arquivo, não sua oficialidade nem correção.

## Fases de implementação

- Fase 1: benchmark determinístico e métricas de cobertura honestas.
- Fase 2: validação independente de extração, testada contra PDFs reais.
- Fase 3: gabarito e explicação.
- Fase 4: avaliação semântica cloud com serviço/modelo escolhido apenas após teste e aprovação de custos.
- Fase 5: painel de evidências, histórico e revisão.

## Política de custos

A arquitetura deve operar dentro de recursos gratuitos disponíveis e expor limites/consumo. "Grátis" não é garantia de uso ilimitado: CI, armazenamento, processamento, serviços hospedados e tráfego podem ter quotas, restrições ou cobranças. Antes de habilitar um serviço externo, confirmar termos atuais, quota, retenção, privacidade e método de autenticação.

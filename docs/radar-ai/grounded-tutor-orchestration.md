# Orquestração do Professor IA fundamentado

O módulo `src/radar-ai/grounded-tutor.js` conecta a recuperação determinística de trechos ao avaliador de respostas, sem acoplar o núcleo a um fornecedor de modelo.

## Fluxo

1. Recupera trechos com o mecanismo lexical atual e preserva ID, título, URL, licença, atribuição, disciplina e assunto.
2. Se não houver evidência, encerra sem chamar o adaptador.
3. Quando houver evidência, chama somente o adaptador explicitamente fornecido pelo chamador.
4. Exige resposta estruturada com afirmações, citações literais rastreáveis, referências e etapas pedagógicas.
5. Bloqueia a resposta candidata se qualquer requisito determinístico falhar.
6. Respostas aprovadas recebem o estado `ready-for-review`, não publicação automática.

## Limitações importantes

- O módulo não seleciona, instala ou chama um modelo por conta própria.
- A recuperação continua sendo lexical; não é RAG semântico.
- A correspondência literal de uma citação prova rastreabilidade, não que a fonte implique a afirmação.
- O avaliador estrutural não certifica correção factual, vigência jurídica, qualidade pedagógica ou ganho de aprendizagem.
- O status `ready-for-review` exige revisão humana antes de publicação ou uso como gabarito oficial.

A integração com um endpoint e uma interface de tutor permanece uma etapa separada. Esta implementação cria o contrato executável e testado, mas não ativa geração em produção.

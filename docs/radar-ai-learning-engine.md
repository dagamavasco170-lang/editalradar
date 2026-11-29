# Radar AI — mecanismo de aprendizagem e revisão contínua

## O que está implementado nesta etapa

- A memória de conhecimento existente mantém fontes, documentos e trechos com proveniência e controle de direitos.
- O módulo `belief-system.js` decide se uma afirmação pode ser adicionada, reforçada, contestada ou corrigida.
- A revisão exige duas fontes verificadas e independentes, de autoridade mínima institucional, além de dois pareceres com identificadores distintos e confiança mínima de 0,90.
- Escopo é obrigatório: assunto, jurisdição e população. Uma conclusão sobre o Brasil não pode substituir automaticamente uma conclusão de Portugal, nem uma regra para determinado grupo ser generalizada para todos.
- Regras sensíveis ao tempo só podem ser revistas com evidência posterior à última verificação. Evidência conflitante, fonte fraca ou ausência de independência deixa a crença em revisão.
- Cada decisão pode ser armazenada em `radar_ai_beliefs` e seu histórico em `radar_ai_belief_revisions`. O histórico é somente de inserção para o papel de serviço.
- O gerador e o reparador de espaçamento registram métricas e códigos de problemas em `radar_ai_operation_reviews`, sem guardar enunciados, respostas, prompts ou identificadores de estudantes.

## Como ocorre o ciclo de aperfeiçoamento

1. **Executar:** gerar, revisar, explicar, reparar ou validar conteúdo.
2. **Avaliar:** registrar métricas estruturadas e sinalizar falhas, revisões parciais e conflitos.
3. **Pesquisar:** recuperar fontes com URL, autoria, categoria, licença, data e escopo.
4. **Revisar crenças:** comparar a nova evidência com a versão vigente; nunca usar saída do próprio modelo como prova.
5. **Preservar histórico:** adicionar uma nova versão sem apagar a decisão anterior.
6. **Avaliar regressões:** submeter alterações a testes e benchmarks antes de ativá-las.
7. **Curar exemplos:** somente exemplos sem dados pessoais, com direitos de uso verificados e aprovação humana podem entrar no conjunto de treinamento.

## Limites e segurança

Este mecanismo fornece autocontrole funcional e revisão epistemológica; não significa consciência subjetiva. Ele não treina automaticamente os pesos do modelo, não prova por conta própria a identidade dos revisores e não substitui pesquisa em fontes oficiais. Os dois pareceres precisam vir de revisores realmente distintos na camada que os fornece. Dados de desempenho de um estudante permanecem separados e servem apenas à personalização daquele estudante.

Nenhuma revisão de crença autoriza publicação automática de conteúdo jurídico, alteração autônoma de código, migração de banco, mudança de política ou fine-tuning. Esses passos exigem validação e governança próprias.

## Próximas integrações necessárias

- Conectar o registro de operações aos demais fluxos de tutor, explicação de questão, análise de edital e planejamento de estudo.
- Implementar recuperação de fontes e criação de propostas de crença no fluxo real, não apenas no módulo determinístico.
- Exigir autenticação forte e proveniência verificável para os identificadores dos revisores.
- Construir benchmarks de acurácia factual, atualidade normativa, qualidade pedagógica e taxa de correção de erros.
- Persistir revisões aprovadas de forma transacional, garantindo que crença atual e histórico sejam atualizados juntos.
- Só considerar treinamento de pesos quando houver corpus licenciado suficiente, benchmark independente, validação de privacidade e infraestrutura apropriada.


## Foco exclusivo do modelo

A primeira Radar AI é especializada em **concursos públicos brasileiros**. O escopo cobre editais, órgãos, cargos, bancas, provas, etapas, programas de disciplinas, legislação e jurisprudência relevantes para os certames, questões, diagnóstico de erros, revisão e planejamento de estudos. Matérias gerais entram no corpus somente quando ligadas à preparação para concurso, a um edital ou cargo público.

Solicitações sem relação com concursos ficam fora do domínio do modelo; a experiência deve informar o limite e redirecionar para um contexto de edital, prova, disciplina ou cargo. Exemplos de treinamento precisam declarar o domínio `public-exams-br` e um contexto permitido em `domain-scope.js`. Essa barreira é validada no curador de dataset e também na estrutura persistida.

**Especialização não reduz sozinha o número de parâmetros nem o tamanho do arquivo do modelo-base.** Ela reduz a variedade de tarefas e dados que precisamos cobrir, permitindo testar modelos-base menores e adaptadores especializados. A escolha do menor modelo viável deve depender de benchmark de questões reais e de provas ainda não vistas no treinamento. Leis e editais sujeitos a mudanças devem continuar vindo de recuperação de fontes atuais, não ser memorizados apenas nos pesos.

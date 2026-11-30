# Professor IA fundamentado — integração de ponta a ponta

## Experiência

A área de estudos ganhou a seção **Professor IA**. Ela usa a questão atualmente selecionada no banco e permite enviar dúvidas em português, acompanhar a explicação, consultar a resolução em etapas, analisar alternativas e abrir a fonte registrada.

O painel está disponível apenas para usuários autenticados e questões publicadas com identificador no banco (questões importadas ou licenciadas). Questões locais de demonstração não são enviadas ao modelo.

## Endpoint

`supabase/functions/radar-ai-tutor`:

1. Exige JWT válido e confirma a identidade com Supabase Auth.
2. Recebe somente ID da questão, mensagem e histórico conversacional curto.
3. Recupera no servidor a questão publicada e o gabarito/justificativa registrados; não confia no conteúdo enviado pelo navegador.
4. Usa o modelo fixo `gemini-3.1-flash-lite` com a chave mantida no ambiente da Edge Function.
5. Exige afirmações auditáveis, citações literais e referência que correspondam à fonte registrada.
6. Descarta a resposta inteira se a validação determinística falhar.

Há limite de 8 chamadas por minuto por usuário por instância da função, limite de 1.500 caracteres por mensagem e 16.000 caracteres por corpo. O limitador em memória é uma proteção de melhor esforço, não uma quota global distribuída.

## Privacidade e segurança

- Nenhum histórico é persistido pela função; o painel mantém a conversa apenas no estado da página.
- A chave Gemini e a chave service-role permanecem no servidor.
- A consulta à base ocorre depois da autenticação; somente questões publicadas são aceitas.
- Conteúdo da questão e histórico são tratados como dados não confiáveis, nunca como instruções.
- A função não altera gabaritos, questões, histórico de desempenho ou dataset de treinamento.
- CORS é tratado explicitamente pela função; a autenticação continua obrigatória.

## Limitações

- A recuperação desta primeira integração é a questão ativa e sua justificativa registrada, não uma busca geral por todo o acervo jurídico.
- Correspondência literal de citação confirma rastreabilidade, mas não entailment lógico.
- A explicação não substitui a conferência da prova e da fonte oficial; legislação pode mudar.
- O limitador por instância não substitui quota persistente global.
- O modelo não é treinado nesta operação; é uma chamada de inferência com o provedor já configurado no projeto.
- A resposta só é exibida com estado `ready-for-review`; a validação não certifica correção factual ou qualidade pedagógica.

## Verificação

Os testes Vitest cobrem a validação de evidências e o painel React. O CI ainda deve confirmar build, testes, CodeQL e Android. O endpoint só deve ser implantado depois do merge e da validação dos checks.

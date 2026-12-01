# Política de ingestão equilibrada de questões

Esta diretriz deve ser considerada em todo desenvolvimento, revisão ou refatoração relacionado à extração/importação de questões de provas em PDF.

## Princípio
**Tolerância no processamento, rigor proporcional na publicação.** A ingestão deve ser permissiva, rápida e automatizada. Não acrescentar burocracia, gates ou validações redundantes sem demonstrar benefício real. A prioridade é recuperar e aproveitar questões válidas.

## Regras
1. **Extrair primeiro:** pequenas falhas de OCR, espaçamento, quebras de linha, layout ou confiança não devem, por si só, impedir a extração.
2. **Validar o essencial:** manter verificações que protejam contra conteúdo vazio/truncado, alternativas obrigatórias ausentes, duplicação, gabarito conflitante e perda de elementos relevantes (tabelas, imagens, fórmulas).
3. **Falha isolada, não lote inteiro:** processar e preservar questões válidas mesmo quando outras falham. Isolar somente as questões problemáticas para recuperação, reprocessamento ou revisão.
4. **Recuperação automática antes da rejeição:** usar OCR alternativo, resolução/preprocessamento, correção de layout e reconstrução de formatação quando isso for útil. Não inventar ou alterar o conteúdo do PDF.
5. **Confiança OCR é um sinal, não um gate absoluto:** combinar confiança com evidências estruturais e verificações essenciais. Não bloquear uma questão exclusivamente por um score de OCR, quando seu conteúdo estiver íntegro e legível.
6. **Revisão humana excepcional:** exigir revisão somente para casos realmente ambíguos, ilegíveis ou com risco de alteração de conteúdo; não fazer revisão manual o padrão de todos os lotes.
7. **Proporcionalidade e simplicidade:** evitar múltiplas etapas que repitam a mesma validação, limiares rígidos, estados excessivos, classificações desnecessárias ou reprocessamentos caros. Preferir regras claras, pequenas e testáveis.
8. **Fidelidade ao PDF oficial:** preservar transcrição, enunciado, alternativas, numeração, gabarito, tabelas, imagens e fórmulas. Normalizar apenas formatação que não mude o sentido. Não completar conteúdo por suposição.
9. **Rastreabilidade mínima:** manter fonte/documento e metadados essenciais para identificar a origem da questão, sem transformar cada ingestão em auditoria extensa.
10. **Publicação segura:** somente questões que atendam à integridade mínima devem ficar disponíveis ao estudante; questões incertas podem ficar isoladas sem bloquear o restante do lote.

## Fluxo preferido
PDF → extração de texto/layout → validação essencial → correções automáticas/reprocessamento quando necessário → publicação das questões válidas → isolamento das questões problemáticas.

## Direção de implementação
Ao tocar na ingestão, primeiro procurar simplificar o fluxo existente e reaproveitar mecanismos. Não criar outro pipeline paralelo nem adicionar novos gates por reflexo. Antes de introduzir uma validação, explicar internamente qual risco concreto ela evita, se já existe proteção equivalente e se pode ser aplicada apenas à questão afetada. Favorecer alta taxa de recuperação, baixo custo e manutenção simples.

Esta política não autoriza inventar questões, gabaritos ou conteúdo ausente, nem remover proteções contra corrupção, duplicação ou perda de dados.

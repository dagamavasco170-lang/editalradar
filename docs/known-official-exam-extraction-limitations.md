# Limitações conhecidas da extração visual de provas oficiais

## Decisão de engenharia

A integração do pipeline não depende de o OCR reconstruir perfeitamente cada questão. O contrato é preservar a evidência de origem, conservar os candidatos reconhecidos e impedir a publicação de conteúdo cuja transcrição ou estrutura não foi validada.

Os casos abaixo são limitações conhecidas do extrator, não tarefas para repetir indefinidamente as mesmas heurísticas de segmentação:

| Questão | Limitação observada | Tratamento |
| --- | --- | --- |
| 28 | Símbolos lógicos são confundidos pelo OCR (por exemplo, `∨`, `∧` e `¬`). | Preservar o texto OCR como evidência não validada; conferir a página oficial visualmente antes de corrigir a transcrição. |
| 35 | O OCR/parser pode anexar o começo da questão seguinte e o rodapé à alternativa E. | Manter a estrutura como `needs_review`; não reconstruir alternativas automaticamente nem publicar. |
| 36 | A fronteira da questão pode não ser reconhecida quando o conteúdo vem concatenado à questão anterior. | Não fabricar um candidato completo. Recuperar a página de origem e cadastrar/reconstruir a questão somente após conferência humana. |

Esses casos não devem bloquear a integração da infraestrutura desde que o conteúdo de origem permaneça recuperável e os registros afetados continuem inelegíveis para publicação automática.

## Evidência de origem e retenção

O worker calcula e registra SHA-256 do PDF oficial e a URL de origem. Nos modos `stage` e `publish`, renderiza e arquiva **todas as páginas** da prova e do gabarito no bucket privado `official-exam-question-images`, usando caminhos determinísticos por hash e número da página:

- prova: `<sha256-da-prova>/page-0001.jpg`, etc.;
- gabarito: `<sha256-do-gabarito>/page-0001.jpg`, etc.

Cada importação em revisão recebe o caminho da imagem da página correspondente, além do hash, URL, número da página e número original da questão. A imagem da página é evidência visual para revisão; ela não substitui nem altera o PDF oficial. A fonte original continua identificada pela URL e pelo SHA-256.

O bucket é privado. As páginas só podem ser lidas por administradores enquanto os itens estiverem pendentes; a política de leitura pública exige que a questão esteja publicada e aprovada.

**Limite importante:** `dry-run` não persiste imagens nem registros no Supabase. O último dry-run desta PR confirmou 69 candidatos, 69 em quarentena, zero publicados e zero pré-cadastrados. Portanto, ele valida a extração e os bloqueios, mas não comprova que objetos foram gravados no Storage. A retenção persistente ocorre no modo `stage`/ `publish`; para estes casos, deve-se usar `stage`, que mantém os itens privados e pendentes de revisão.

## Regras de publicação

- `extraction_status: needs_review` ou qualquer sinalizador de extração impede a elegibilidade automática.
- Ausência, corrupção ou duplicidade de alternativas não pode ser corrigida por inferência de IA/OCR.
- A imagem oficial da página, o PDF identificado por URL/hash e o gabarito definitivo devem ser conferidos antes de uma transcrição corrigida receber aprovação humana.
- O modo `stage` pode guardar candidatos incompletos na fila privada, mas não os publica.
- O modo `publish` continua sujeito a todos os gates existentes; a aprovação dos workflows não equivale à aprovação humana da transcrição.
- Questões 28, 35 e 36 permanecem pendentes de revisão. A integração desta infraestrutura não declara essas transcrições corretas nem autoriza sua publicação.

## Critério para encerrar esta limitação

A limitação pode permanecer aberta após o merge da infraestrutura. Ela só é encerrada para cada questão quando uma pessoa confere a página oficial, registra a transcrição literal, verifica as alternativas e o gabarito e conclui a revisão no fluxo administrativo. Até lá, preservar a fonte e bloquear a publicação é o comportamento correto.

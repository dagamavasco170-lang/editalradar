# Imagens originais de provas oficiais

## Renderização local

O importador mantém a extração textual existente. Para preservar também a aparência da prova, renderize as páginas do mesmo PDF oficial:

```bash
node scripts/render-official-exam-pages.mjs --pdf prova.pdf --out-dir ./prova-imagens
```

Opcionalmente, limite às páginas relevantes:

```bash
node scripts/render-official-exam-pages.mjs --pdf prova.pdf --out-dir ./prova-imagens --pages 12,13,14
```

O utilitário valida a assinatura PDF, limita o arquivo a 25 MB e 300 páginas, renderiza JPEG a 120 DPI e limita cada imagem a 5 MB. Os nomes são estáveis (`page-0001.jpg`) para associar a imagem à página registrada no manifesto. Ele não altera nem substitui o PDF original.

## Fluxo de armazenamento

As imagens são enviadas ao bucket privado `official-exam-question-images`, associadas ao hash SHA-256 do PDF e ao número da página. A fila administrativa pode visualizar os arquivos pendentes; estudantes só podem obter imagens de questões já publicadas e aprovadas. O texto extraído continua separado da imagem original.

A imagem é da página inteira, não um recorte inferido por OCR. Isso preserva colunas, figuras, tabelas, fórmulas e contexto de diagramação sem arriscar cortar conteúdo. A interface pode exibir a página junto ao enunciado e às alternativas interativas.

## Direitos e revisão

Renderizar uma página não concede licença para republicá-la. O mesmo fluxo de revisão de direitos já existente deve aprovar a fonte e avaliar elementos de terceiros. A imagem permanece privada enquanto a importação estiver pendente ou rejeitada. Não há publicação automática.

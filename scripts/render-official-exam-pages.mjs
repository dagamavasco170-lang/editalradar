#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { constants as fsConstants, existsSync } from "node:fs";
import { mkdir, mkdtemp, open, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const MAX_SOURCE_PDF_BYTES = 25 * 1024 * 1024;
export const MAX_SOURCE_PDF_PAGES = 300;
export const SOURCE_IMAGE_DPI = 120;

function command(name, args) {
  return execFileSync(name, args, {
    encoding: "utf8",
    maxBuffer: 4 * 1024 * 1024,
    timeout: 45000,
    stdio: ["ignore", "pipe", "pipe"]
  });
}

export function sourcePageImageName(page) {
  const number = Number(page);
  if (!Number.isInteger(number) || number < 1 || number > MAX_SOURCE_PDF_PAGES) {
    throw new Error("Número de página fora do limite permitido.");
  }
  return "page-" + String(number).padStart(4, "0") + ".jpg";
}

export async function renderOfficialExamPages({ pdfPath, outputDirectory, pages = null }) {
  if (!pdfPath || !outputDirectory) throw new Error("Informe o PDF e a pasta de saída.");
  let tempDirectory = null;
  let sourceHandle = null;
  try {
    sourceHandle = await open(pdfPath, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0));
    const stats = await sourceHandle.stat();
    if (!stats.isFile() || stats.size < 8 || stats.size > MAX_SOURCE_PDF_BYTES) {
      throw new Error("PDF deve ser arquivo local entre 8 bytes e 25 MB.");
    }
    const bytes = await sourceHandle.readFile();
    await sourceHandle.close();
    sourceHandle = null;
    if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-") throw new Error("O arquivo informado não possui assinatura PDF válida.");

    tempDirectory = await mkdtemp(path.join(os.tmpdir(), "editalradar-render-"));
    const safePdf = path.join(tempDirectory, "source.pdf");
    const safeHandle = await open(safePdf, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL, 0o600);
    try { await safeHandle.writeFile(bytes); await safeHandle.sync(); } finally { await safeHandle.close(); }

    const info = command("pdfinfo", [safePdf]);
    const pageCount = Number(info.match(/^Pages:\s+(\d+)/m)?.[1] || 0);
    if (!pageCount || pageCount > MAX_SOURCE_PDF_PAGES) {
      throw new Error("PDF sem paginação identificável ou acima do limite de " + MAX_SOURCE_PDF_PAGES + " páginas.");
    }
    const selectedPages = pages == null
      ? Array.from({ length: pageCount }, (_, index) => index + 1)
      : [...new Set(pages.map(Number))].sort((a, b) => a - b);
    if (!selectedPages.length || selectedPages.some(page => !Number.isInteger(page) || page < 1 || page > pageCount)) {
      throw new Error("A lista de páginas contém valores inválidos.");
    }
    await mkdir(outputDirectory, { recursive: true });
    const outputs = [];
    for (const page of selectedPages) {
      const filename = sourcePageImageName(page);
      const destination = path.join(outputDirectory, filename);
      const prefix = path.join(tempDirectory, "rendered-page");
      command("pdftoppm", [
        "-f", String(page), "-l", String(page), "-r", String(SOURCE_IMAGE_DPI),
        "-singlefile", "-jpeg", "-jpegopt", "quality=84,optimize=y", safePdf, prefix
      ]);
      const rendered = prefix + ".jpg";
      if (!existsSync(rendered)) throw new Error("Não foi possível renderizar a página " + page + ".");
      const image = await readFile(rendered);
      if (image.length < 100 || image.length > 5 * 1024 * 1024
        || image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff) {
        throw new Error("Imagem de página inválida ou acima de 5 MB: " + page);
      }
      let outputHandle;
      try {
        outputHandle = await open(destination, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL, 0o600);
      } catch (error) {
        if (error?.code === "EEXIST") throw new Error("O arquivo já existe e não será sobrescrito: " + destination);
        throw error;
      }
      try { await outputHandle.writeFile(image); await outputHandle.sync(); } finally { await outputHandle.close(); }
      outputs.push({ page, filename, bytes: image.length, mime_type: "image/jpeg" });
    }
    return { pageCount, dpi: SOURCE_IMAGE_DPI, images: outputs };
  } finally {
    if (sourceHandle) await sourceHandle.close().catch(() => {});
    if (tempDirectory) await rm(tempDirectory, { recursive: true, force: true });
  }
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--pdf") args.pdfPath = argv[++index];
    else if (argv[index] === "--out-dir") args.outputDirectory = argv[++index];
    else if (argv[index] === "--pages") args.pages = String(argv[++index] || "").split(",").filter(Boolean).map(Number);
    else if (argv[index] === "--help" || argv[index] === "-h") args.help = true;
    else throw new Error("Argumento desconhecido: " + argv[index]);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log("Uso: node scripts/render-official-exam-pages.mjs --pdf prova.pdf --out-dir ./prova-imagens [--pages 1,2,3]");
    return;
  }
  if (!args.pdfPath || !args.outputDirectory) throw new Error("Informe --pdf e --out-dir. Use --help para ver o formato.");
  const result = await renderOfficialExamPages(args);
  console.log("Páginas renderizadas: " + result.images.length + "/" + result.pageCount + " em " + result.dpi + " DPI.");
  for (const image of result.images) console.log(image.page + "\t" + image.filename + "\t" + image.bytes + " bytes");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error?.message || String(error)); process.exitCode = 1; });
}

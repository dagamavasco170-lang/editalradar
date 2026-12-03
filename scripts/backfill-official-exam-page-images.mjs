#!/usr/bin/env node
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { normalizeSupabaseProjectUrl, fetchOfficialResource, createOfficialPageImageUploadTarget } from "./automatic-official-exam-ingestion.mjs";
import { isTrustedOfficialUrl } from "../src/lib/official-sources.js";

const MAX_DOCS = 10;
const MAX_PAGES_PER_DOC = 120;
const IMAGE_BUCKET = "official-exam-question-images";
const BASE = normalizeSupabaseProjectUrl(process.env.SUPABASE_URL);
const SERVICE_ROLE_KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "");
const KEY = SERVICE_ROLE_KEY || String(process.env.SUPABASE_ANON_KEY || "");
const headers = { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json" };

export function validateApplyGuard({ apply = false, serviceRoleKey = "", enabled = "" } = {}) {
  if (!apply) return true;
  if (!serviceRoleKey) throw new Error("Gravação exige SUPABASE_SERVICE_ROLE_KEY; chave de leitura não pode gravar.");
  if (enabled !== "true") throw new Error("Gravação bloqueada: configure EXAM_IMAGE_BACKFILL_APPLY_ENABLED=true como secret do Environment de produção após configurar aprovação obrigatória.");
  return true;
}
export function sha256(bytes) { return createHash("sha256").update(bytes).digest("hex"); }
export function countLinkedPairs(pairs) { return pairs.filter(pair => pair.linked === true).length; }
export function objectPath(hash, page) {
  if (!/^[a-f0-9]{64}$/.test(String(hash))) throw new Error("Hash SHA-256 inválido.");
  const n = Number(page);
  if (!Number.isInteger(n) || n < 1 || n > MAX_PAGES_PER_DOC) throw new Error("Página fora do limite.");
  return hash + "/page-" + String(n).padStart(4, "0") + ".jpg";
}
export function isImportPageValid(row) {
  const hash = String(row?.source_document_sha256 || "").toLowerCase();
  const page = Number(row?.source_page);
  return /^[a-f0-9]{64}$/.test(hash)
    && Number.isInteger(page)
    && page >= 1
    && page <= MAX_PAGES_PER_DOC;
}
export function isQuestionPageMatch(row, question) {
  const rowHash = String(row?.source_document_sha256 || "").toLowerCase();
  const questionHash = String(question?.source_document_sha256 || "").toLowerCase();
  const rowPage = Number(row?.source_page);
  const questionPage = Number(question?.source_page);
  return isImportPageValid(row)
    && rowHash === questionHash
    && Number.isInteger(questionPage)
    && questionPage === rowPage;
}
export function shouldLinkQuestionImage(row, question) {
  return (row?.status === "published" || row?.status === "quarantined")
    && isQuestionPageMatch(row, question);
}
export function hasStorageObject(rows, expectedPath) {
  const expectedName = String(expectedPath || "").split("/").pop();
  return Boolean(expectedName) && Array.isArray(rows)
    && rows.some(item => String(item?.name || "") === expectedName);
}

async function rest(pathname, init = {}) {
  const response = await fetch(BASE + "/rest/v1/" + pathname, {
    ...init,
    headers: { ...headers, ...(init.headers || {}) },
    signal: AbortSignal.timeout(30000)
  });
  const text = await response.text();
  if (!response.ok) throw new Error("Supabase REST " + response.status + ": " + text.slice(0, 400));
  return text ? JSON.parse(text) : null;
}

async function listStorageObjects(prefix) {
  const response = await fetch(BASE + "/storage/v1/object/list/" + encodeURIComponent(IMAGE_BUCKET), {
    method: "POST",
    headers,
    body: JSON.stringify({
      prefix,
      limit: MAX_PAGES_PER_DOC,
      offset: 0,
      sortBy: { column: "name", order: "asc" }
    }),
    signal: AbortSignal.timeout(30000)
  });
  const text = await response.text();
  if (!response.ok) throw new Error("Storage list HTTP " + response.status + ": " + text.slice(0, 400));
  const rows = text ? JSON.parse(text) : [];
  if (!Array.isArray(rows)) throw new Error("Storage list retornou formato inesperado.");
  return rows;
}

export async function rollbackLinkedPairs(pairs, restFn = rest) {
  const rollbackFailures = [];
  for (const pair of [...pairs].reverse()) {
    const importPath = "study_exam_question_imports?id=eq." + encodeURIComponent(pair.importId)
      + "&source_page_image_path=eq." + encodeURIComponent(pair.object);
    const targets = [];
    // The import row is appended before its PATCH so a later question-link
    // failure can be compensated. Roll back the import only after its write
    // was confirmed; a not-yet-linked import must not create a false failure.
    if (pair.linked === true) targets.push([importPath, "import"]);
    if (pair.questionId) {
      const questionPath = "study_questions?id=eq." + encodeURIComponent(pair.questionId)
        + "&source_page_image_path=eq." + encodeURIComponent(pair.object);
      targets.push([questionPath, "question"]);
    }
    for (const [tablePath, label] of targets) {
      try {
        const result = await restFn(tablePath, {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({ source_page_image_path: null })
        });
        if (!Array.isArray(result) || result.length !== 1) {
          throw new Error("Rollback não confirmou exatamente um registro atualizado.");
        }
      } catch (error) {
        rollbackFailures.push({
          id: label === "import" ? pair.importId : pair.questionId,
          type: label,
          reason: String(error?.message || error).slice(0, 200)
        });
      }
    }
  }
  return rollbackFailures;
}

function renderPage(pdf, page, output) {
  execFileSync("pdftoppm", [
    "-f", String(page), "-l", String(page), "-r", "240", "-singlefile",
    "-jpeg", "-jpegopt", "quality=84,optimize=y", pdf, output
  ], { timeout: 30000, stdio: ["ignore", "pipe", "pipe"] });
}
async function uploadImage(hash, page, image) {
  if (image.length < 100 || image.length > 5 * 1024 * 1024
    || image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff) {
    throw new Error("JPEG inválido ou acima de 5 MB.");
  }
  const target = createOfficialPageImageUploadTarget(hash, page, BASE);
  const response = await fetch(target.url, {
    method: "POST",
    redirect: "error",
    headers: { ...headers, "Content-Type": "image/jpeg", "x-upsert": "true" },
    body: image,
    signal: AbortSignal.timeout(45000)
  });
  if (!response.ok) {
    throw new Error("Storage upload HTTP " + response.status + ": " + (await response.text()).slice(0, 300));
  }
  return target.objectPath;
}

export async function runImageBackfill({ apply = false, documentLimit = MAX_DOCS } = {}) {
  if (!BASE || !KEY) throw new Error("Credenciais Supabase de leitura não configuradas.");
  validateApplyGuard({
    apply,
    serviceRoleKey: SERVICE_ROLE_KEY,
    enabled: process.env.EXAM_IMAGE_BACKFILL_APPLY_ENABLED
  });
  const limit = Math.max(1, Math.min(MAX_DOCS, Number(documentLimit) || MAX_DOCS));
  const rows = await rest(
    "study_exam_question_imports?select=id,status,source_document_sha256,exam_pdf_url,source_page,published_question_id,source_page_image_path"
    + "&status=in.(published,quarantined)&source_page_image_path=is.null&order=id.asc&limit=1000"
  );
  const questions = await rest(
    "study_questions?select=id,source_document_sha256,source_page,source_page_image_path"
    + "&origin=eq.exam_import&limit=1000"
  );
  const qById = new Map((questions || []).map(question => [String(question.id), question]));
  let skipped = 0;
  const seenPublishedQuestionIds = new Set();
  const candidates = (rows || []).filter(row => {
    if (!isImportPageValid(row) || !row.exam_pdf_url) {
      skipped++;
      return false;
    }
    if (row.status === "quarantined") return true;
    if (row.status !== "published") {
      skipped++;
      return false;
    }
    const questionId = String(row.published_question_id || "");
    const question = qById.get(questionId);
    if (!questionId || !shouldLinkQuestionImage(row, question)) {
      skipped++;
      return false;
    }
    const expected = objectPath(row.source_document_sha256, row.source_page);
    if (question.source_page_image_path && question.source_page_image_path !== expected) {
      skipped++;
      return false;
    }
    if (seenPublishedQuestionIds.has(questionId)) {
      skipped++;
      return false;
    }
    seenPublishedQuestionIds.add(questionId);
    return true;
  });

  const groups = new Map();
  for (const row of candidates) {
    const hash = String(row.source_document_sha256).toLowerCase();
    const key = hash + "|" + row.exam_pdf_url;
    if (!groups.has(key)) groups.set(key, { hash, url: row.exam_pdf_url, rows: [] });
    groups.get(key).rows.push(row);
  }

  const selected = [...groups.values()].slice(0, limit);
  const report = {
    mode: apply ? "apply" : "dry-run",
    groupsFound: groups.size,
    documentsSelected: selected.length,
    pagesPlanned: 0,
    objectsAlreadyExist: 0,
    objectsMissing: 0,
    imagesUploaded: 0,
    rowsLinked: 0,
    skipped,
    orphanedUploads: [],
    failures: [],
    documents: []
  };

  for (const group of selected) {
    const pages = [...new Set(group.rows.map(row => Number(row.source_page)))].sort((a, b) => a - b);
    if (pages.some(page => !Number.isInteger(page) || page < 1 || page > MAX_PAGES_PER_DOC)) {
      report.failures.push({ hash: group.hash, reason: "Página inválida ou acima do limite de renderização; grupo ignorado." });
      continue;
    }

    let storageRows;
    try {
      storageRows = await listStorageObjects(group.hash);
    } catch (error) {
      report.failures.push({
        hash: group.hash,
        source: group.url,
        reason: "Não foi possível verificar os objetos existentes no Storage: " + String(error?.message || error).slice(0, 300)
      });
      continue;
    }

    const pagePlans = pages.map(page => {
      const object = objectPath(group.hash, page);
      const exists = hasStorageObject(storageRows, object);
      return { page, object, exists };
    });
    const existingCount = pagePlans.filter(page => page.exists).length;
    const missingCount = pagePlans.length - existingCount;
    report.pagesPlanned += pages.length;
    report.objectsAlreadyExist += existingCount;
    report.objectsMissing += missingCount;
    report.documents.push({
      hash: group.hash,
      source: group.url,
      statusCounts: {
        published: group.rows.filter(row => row.status === "published").length,
        quarantined: group.rows.filter(row => row.status === "quarantined").length
      },
      pages: pagePlans,
      questionLinks: group.rows.map(row => ({
        importId: row.id,
        status: row.status,
        questionId: row.published_question_id,
        page: Number(row.source_page),
        object: objectPath(group.hash, row.source_page)
      }))
    });
    if (!apply) continue;

    let temp;
    const linkedPairs = [];
    const uploadedObjects = [];
    try {
      if (missingCount > 0) {
        let sourceUrl;
        try { sourceUrl = new URL(group.url); } catch { throw new Error("URL do PDF inválida."); }
        if (sourceUrl.protocol !== "https:" || sourceUrl.username || sourceUrl.password
          || (sourceUrl.port && sourceUrl.port !== "443") || !isTrustedOfficialUrl(sourceUrl.href)) {
          throw new Error("URL do PDF fora da lista oficial permitida.");
        }
        const pdf = await fetchOfficialResource(sourceUrl.href, { maxBytes: 25 * 1024 * 1024 });
        if (!pdf.isPdf) throw new Error("URL não retornou PDF.");
        if (sha256(pdf.bytes) !== group.hash) {
          throw new Error("SHA-256 do PDF não corresponde ao documento registrado; vínculo bloqueado.");
        }
        temp = await mkdtemp(path.join(os.tmpdir(), "editalradar-image-backfill-"));
        const pdfPath = path.join(temp, "source.pdf");
        await writeFile(pdfPath, pdf.bytes, { flag: "wx", mode: 0o600 });
        for (const plan of pagePlans.filter(page => !page.exists)) {
          const prefix = path.join(temp, "page-" + String(plan.page));
          renderPage(pdfPath, plan.page, prefix);
          const image = await readFile(prefix + ".jpg");
          const object = await uploadImage(group.hash, plan.page, image);
          report.imagesUploaded++;
          uploadedObjects.push(object);
          plan.exists = true;
        }
      }

      for (const plan of pagePlans) {
        for (const row of group.rows.filter(item => Number(item.source_page) === plan.page)) {
          let linkedQuestionId = null;
          const questionId = String(row.published_question_id || "");
          const question = qById.get(questionId);
          const questionMatchesImport = shouldLinkQuestionImage(row, question);
          if (row.status === "published" && !questionMatchesImport) {
            throw new Error("Questão publicada não corresponde ao hash e à página da importação.");
          }
          if (questionMatchesImport) {
            if (!question.source_page_image_path) {
              const questionPath = "study_questions?id=eq." + encodeURIComponent(question.id)
                + "&origin=eq.exam_import"
                + "&source_document_sha256=eq." + encodeURIComponent(group.hash)
                + "&source_page=eq." + encodeURIComponent(String(plan.page))
                + "&source_page_image_path=is.null";
              const qUpdated = await rest(questionPath, {
                method: "PATCH",
                headers: { Prefer: "return=representation" },
                body: JSON.stringify({ source_page_image_path: plan.object })
              });
              if (!Array.isArray(qUpdated) || qUpdated.length !== 1) {
                throw new Error("Questão não atualizada (identidade, hash, página ou condição mudou).");
              }
              linkedQuestionId = question.id;
            } else if (question.source_page_image_path !== plan.object) {
              throw new Error("Questão já possui caminho de imagem diferente; vínculo não será sobrescrito.");
            }
          }

          const pair = { questionId: linkedQuestionId, importId: row.id, object: plan.object, linked: false };
          linkedPairs.push(pair);
          const importPath = "study_exam_question_imports?id=eq." + encodeURIComponent(row.id)
            + "&status=eq." + encodeURIComponent(row.status)
            + "&source_page_image_path=is.null";
          const iUpdated = await rest(importPath, {
            method: "PATCH",
            headers: { Prefer: "return=representation" },
            body: JSON.stringify({ source_page_image_path: plan.object })
          });
          if (!Array.isArray(iUpdated) || iUpdated.length !== 1) {
            throw new Error("Importação não atualizada (status ou condição mudou).");
          }
          pair.linked = true;
          report.rowsLinked++;
        }
      }
    } catch (error) {
      // Compensate only database links written in this document. Keep Storage objects:
      // they are deterministic and may already be shared by other imports/questions.
      const rollbackFailures = await rollbackLinkedPairs(linkedPairs, rest);
      if (rollbackFailures.length) report.rollbackFailures = (report.rollbackFailures || []).concat(rollbackFailures);
      report.rowsLinked -= countLinkedPairs(linkedPairs);
      report.orphanedUploads.push(...uploadedObjects);
      report.failures.push({
        hash: group.hash,
        source: group.url,
        reason: String(error?.message || error).slice(0, 400)
      });
    } finally {
      if (temp) await rm(temp, { recursive: true, force: true }).catch(() => {});
    }
  }
  return report;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const limitArg = process.argv.find((arg, i) => process.argv[i - 1] === "--limit");
  const report = await runImageBackfill({ apply, documentLimit: limitArg ? Number(limitArg) : MAX_DOCS });
  console.log(JSON.stringify(report, null, 2));
  if (apply && report.failures.length) process.exitCode = 1;
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main().catch(error => { console.error(error.message || error); process.exitCode = 1; });
}

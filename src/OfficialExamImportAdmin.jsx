import React, { useCallback, useEffect, useState } from "react";
import { isTrustedOfficialUrl } from "./lib/official-sources.js";
import { fetchCompleteAdminInventory } from "./lib/complete-admin-inventory.js";
import {
  buildOrphanedQuestionReviewRows,
  buildQuestionManifestDriftRows,
} from "./lib/orphaned-question-review.js";

const RIGHTS_TO_LICENSE = {
  official_publication: "official_publication",
  public_domain: "public_domain",
  permission_granted: "permission_granted",
  cc_by: "cc_by",
  cc_by_sa: "cc_by_sa",
};
const rightsLabel = (value) =>
  ({
    official_publication: "Prova oficial divulgada",
    public_domain: "Domínio público",
    permission_granted: "Autorização expressa",
    cc_by: "CC BY",
    cc_by_sa: "CC BY-SA",
    other_reviewed: "Outro fundamento revisado",
  })[value] ||
  value ||
  "Não informado";
const isHttps = (value) => {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
};
const qualityFlagReferences = (flag) => {
  const parts = [];
  if (Array.isArray(flag.pages) && flag.pages.length)
    parts.push("Páginas: " + flag.pages.filter(Number.isInteger).join(", "));
  if (Array.isArray(flag.items) && flag.items.length) {
    const references = flag.items
      .map((item) => {
        const question = Number.isInteger(item?.questionNumber)
          ? "questão " + item.questionNumber
          : null;
        const page = Number.isInteger(item?.page)
          ? "página " + item.page
          : null;
        return [question, page].filter(Boolean).join(" · ");
      })
      .filter(Boolean);
    if (references.length) parts.push(references.join("; "));
  }
  if (
    Array.isArray(flag.missingQuestionNumbers) &&
    flag.missingQuestionNumbers.length
  )
    parts.push("Numeração ausente: " + flag.missingQuestionNumbers.join(", "));
  return parts.join(" — ");
};

async function fingerprintOfficialExamQuestion(prompt, options) {
  const optionText = (Array.isArray(options) ? options : [])
    .map(
      (option) => String(option?.id ?? "") + " " + String(option?.text ?? ""),
    )
    .join(" ");
  const normalized = (String(prompt ?? "") + " " + optionText)
    .normalize("NFKC")
    .normalize("NFD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(normalized),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export default function OfficialExamImportAdmin({ authClient, userId }) {
  const [rows, setRows] = useState([]);
  const [orphanRows, setOrphanRows] = useState([]);
  const [orphanQueueVerified, setOrphanQueueVerified] = useState(false);
  const [orphanQueueError, setOrphanQueueError] = useState("");
  const [manifestDriftRows, setManifestDriftRows] = useState([]);
  const [manifestDriftVerified, setManifestDriftVerified] = useState(false);
  const [manifestDriftError, setManifestDriftError] = useState("");
  const [driftVisibleCount, setDriftVisibleCount] = useState(20);
  const [answers, setAnswers] = useState({});
  const [editedPrompts, setEditedPrompts] = useState({});
  const [editedOptions, setEditedOptions] = useState({});
  const [notes, setNotes] = useState({});
  const [explanations, setExplanations] = useState({});
  const [confirmed, setConfirmed] = useState({});
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [uploadBusy, setUploadBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [kind, setKind] = useState("info");
  const [tableReady, setTableReady] = useState(true);

  const refresh = useCallback(async () => {
    if (!authClient || !userId) return;
    setLoading(true);
    try {
      const pageSize = 500;
      const maxQueueRows = 10000;
      const allRows = [];
      const fetchPage = async (cursor, size) => {
        let query = authClient
          .from("study_exam_question_imports")
          .select(
            "id,board,exam_name,exam_year,discipline,topic,difficulty,question_format,role_name,source_url,exam_pdf_url,source_document_sha256,source_page,source_question_number,source_page_image_path,prompt,options,suggested_answer,gabarito_source_url,gabarito_document_sha256,fingerprint,rights_basis,official_release_verified,rights_holder,license_proof_url,source_terms_url,source_restrictions,source_license,source_attribution,rights_review_status,quality_review,auto_validation_evidence,status,review_notes,created_at",
          )
          .in("status", ["pending", "quarantined"])
          .is("reviewed_by", null)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .limit(size);
        if (cursor)
          query = query.or(
            "created_at.lt." +
              cursor.created_at +
              ",and(created_at.eq." +
              cursor.created_at +
              ",id.gt." +
              cursor.id +
              ")",
          );
        const { data, error } = await query;
        if (error) throw error;
        return data || [];
      };
      let cursor = null;
      let queueComplete = false;
      while (allRows.length < maxQueueRows) {
        const page = await fetchPage(cursor, pageSize);
        allRows.push(...page);
        if (page.length < pageSize) {
          queueComplete = true;
          break;
        }
        cursor = page[page.length - 1];
      }
      if (!queueComplete && allRows.length === maxQueueRows) {
        const overflow = await fetchPage(cursor, 1);
        if (overflow.length)
          throw new Error(
            "A fila excede o limite de segurança de 10.000 registros. A lista não foi apresentada parcialmente; é necessária revisão operacional.",
          );
        queueComplete = true;
      }
      if (!queueComplete)
        throw new Error(
          "Não foi possível confirmar a leitura integral da fila administrativa.",
        );
      const hydrated = [];
      for (let offset = 0; offset < allRows.length; offset += 50) {
        const batch = await Promise.all(
          allRows.slice(offset, offset + 50).map(async (row) => {
            const evidencePaths = Array.isArray(
              row.auto_validation_evidence?.proofQuestionPageImagePaths,
            )
              ? row.auto_validation_evidence.proofQuestionPageImagePaths.filter(
                  Boolean,
                )
              : [];
            const paths = [
              ...new Set(
                evidencePaths.length
                  ? evidencePaths
                  : row.source_page_image_path
                    ? [row.source_page_image_path]
                    : [],
              ),
            ];
            const pageNumbers =
              Array.isArray(row.auto_validation_evidence?.parserOcrPages) &&
              row.auto_validation_evidence.parserOcrPages.length
                ? row.auto_validation_evidence.parserOcrPages.map(Number)
                : [Number(row.source_page)];
            const signed = await Promise.all(
              paths.map(async (path, index) => {
                const { data: imageData } = await authClient.storage
                  .from("official-exam-question-images")
                  .createSignedUrl(path, 3600);
                return {
                  url: imageData?.signedUrl || null,
                  page: pageNumbers[index] || row.source_page,
                  path,
                };
              }),
            );
            const answerKeyExtraction =
              row.auto_validation_evidence?.answerKeyExtraction || null;
            const answerKeyCell = answerKeyExtraction?.cellEvidence || null;
            const answerKeyPage = Number(answerKeyCell?.page);
            const answerKeyHash = String(
              answerKeyExtraction?.sourceSha256 || "",
            ).toLowerCase();
            let answerKeyCellImageUrl = null;
            let answerKeyCellImagePath = null;
            if (
              answerKeyExtraction?.requiresHumanReview === true &&
              /^[a-f0-9]{64}$/.test(answerKeyHash) &&
              Number.isInteger(answerKeyPage) &&
              answerKeyPage >= 1 &&
              answerKeyPage <= 120
            ) {
              answerKeyCellImagePath =
                answerKeyHash +
                "/page-" +
                String(answerKeyPage).padStart(4, "0") +
                ".jpg";
              const { data: imageData } = await authClient.storage
                .from("official-exam-question-images")
                .createSignedUrl(answerKeyCellImagePath, 3600);
              answerKeyCellImageUrl = imageData?.signedUrl || null;
            }
            return {
              ...row,
              source_page_image_urls: signed,
              source_page_image_url: signed[0]?.url || null,
              source_page_images_complete:
                paths.length > 0 &&
                paths.length === pageNumbers.length &&
                signed.every((image) => Boolean(image.url)),
              answer_key_cell_image_url: answerKeyCellImageUrl,
              answer_key_cell_image_path: answerKeyCellImagePath,
            };
          }),
        );
        hydrated.push(...batch);
      }
      setRows(hydrated);
      setTableReady(true);

      // Read-only review of official questions that have no matching import manifest.
      // A candidate by page/metadata is never treated as proof of identity.
      try {
        const [officialQuestions, allImportRows] = await Promise.all([
          fetchCompleteAdminInventory(
            async (cursor, limit) => {
              let query = authClient
                .from("study_questions")
                .select(
                  "id,board,exam_name,exam_year,published,review_status,discipline,topic,source_url,source_document_sha256,source_page,source_question_number,source_fingerprint,prompt,options,updated_at",
                )
                .eq("origin", "exam_import")
                .eq("review_status", "manual_review")
                .eq("published", false)
                .order("id", { ascending: true })
                .limit(limit);
              if (cursor !== null) query = query.gt("id", cursor);
              const { data, error } = await query;
              if (error) throw error;
              return data || [];
            },
            {
              pageSize: 500,
              maxRows: 2000,
              overflowMessage:
                "O inventário de questões órfãs excedeu o limite de segurança; a fila não será apresentada parcialmente.",
            },
          ),
          fetchCompleteAdminInventory(
            async (cursor, limit) => {
              let query = authClient
                .from("study_exam_question_imports")
                .select(
                  "id,board,exam_name,exam_year,source_document_sha256,source_page,source_question_number,fingerprint,status,published_question_id,prompt,options,exam_pdf_url,source_page_image_path,updated_at",
                )
                .order("id", { ascending: true })
                .limit(limit);
              if (cursor !== null) query = query.gt("id", cursor);
              const { data, error } = await query;
              if (error) throw error;
              return data || [];
            },
            {
              pageSize: 500,
              maxRows: 5000,
              overflowMessage:
                "O inventário de manifestos excedeu o limite de segurança; a fila não será apresentada parcialmente.",
            },
          ),
        ]);

        const driftRows = buildQuestionManifestDriftRows(
          officialQuestions,
          allImportRows,
        );
        const signedDriftRows = [];
        for (let offset = 0; offset < driftRows.length; offset += 20) {
          const batch = await Promise.all(
            driftRows.slice(offset, offset + 20).map(async (item) => {
              if (
                !/^[a-f0-9]{64}$/.test(item.source_document_sha256 || "") ||
                !Number.isInteger(item.source_page) ||
                item.source_page < 1 ||
                item.source_page > 120
              ) {
                return {
                  ...item,
                  source_page_image_path: null,
                  source_page_image_url: null,
                };
              }
              const imagePath =
                item.source_document_sha256 +
                "/page-" +
                String(item.source_page).padStart(4, "0") +
                ".jpg";
              try {
                const { data: imageData, error: imageError } =
                  await authClient.storage
                    .from("official-exam-question-images")
                    .createSignedUrl(imagePath, 3600);
                return {
                  ...item,
                  source_page_image_path: imagePath,
                  source_page_image_url: imageError
                    ? null
                    : imageData?.signedUrl || null,
                };
              } catch {
                return {
                  ...item,
                  source_page_image_path: imagePath,
                  source_page_image_url: null,
                };
              }
            }),
          );
          signedDriftRows.push(...batch);
        }
        setManifestDriftRows(signedDriftRows);
        setManifestDriftVerified(true);
        setManifestDriftError("");
        setDriftVisibleCount(20);

        const possibleOrphans = buildOrphanedQuestionReviewRows(
          officialQuestions,
          allImportRows,
          null,
        );
        let answerIds = null;
        if (possibleOrphans.length) {
          const answerResult = await authClient
            .from("study_question_answers")
            .select("question_id")
            .in(
              "question_id",
              possibleOrphans.map((item) => item.id),
            );
          if (!answerResult.error) {
            answerIds = new Set(
              (answerResult.data || []).map((item) => Number(item.question_id)),
            );
          }
        } else {
          answerIds = new Set();
        }

        const reviewRows = buildOrphanedQuestionReviewRows(
          officialQuestions,
          allImportRows,
          answerIds,
        );
        const signedRows = [];
        for (let offset = 0; offset < reviewRows.length; offset += 20) {
          const batch = await Promise.all(
            reviewRows.slice(offset, offset + 20).map(async (item) => {
              if (
                !/^[a-f0-9]{64}$/.test(item.source_document_sha256 || "") ||
                !Number.isInteger(item.source_page) ||
                item.source_page < 1 ||
                item.source_page > 120
              ) {
                return {
                  ...item,
                  source_page_image_path: null,
                  source_page_image_url: null,
                };
              }
              const imagePath =
                item.source_document_sha256 +
                "/page-" +
                String(item.source_page).padStart(4, "0") +
                ".jpg";
              try {
                const { data: imageData, error: imageError } =
                  await authClient.storage
                    .from("official-exam-question-images")
                    .createSignedUrl(imagePath, 3600);
                return {
                  ...item,
                  source_page_image_path: imagePath,
                  source_page_image_url: imageError
                    ? null
                    : imageData?.signedUrl || null,
                };
              } catch {
                return {
                  ...item,
                  source_page_image_path: imagePath,
                  source_page_image_url: null,
                };
              }
            }),
          );
          signedRows.push(...batch);
        }
        setOrphanRows(signedRows);
        setOrphanQueueVerified(answerIds instanceof Set);
        setOrphanQueueError("");
      } catch (orphanError) {
        console.warn(
          "Falha ao carregar a fila de questões oficiais órfãs:",
          orphanError,
        );
        setOrphanRows([]);
        setOrphanQueueVerified(false);
        setOrphanQueueError(
          orphanError?.message ||
            "Não foi possível verificar os registros oficiais sem manifesto.",
        );
        setManifestDriftRows([]);
        setManifestDriftVerified(false);
        setManifestDriftError(
          orphanError?.message ||
            "Não foi possível comparar questões e manifestos nesta atualização.",
        );
      }
    } catch (error) {
      const missing =
        /study_exam_question_imports|schema cache|does not exist|could not find the table/i.test(
          String(error?.message || ""),
        );
      setTableReady(!missing);
      setMessage(
        missing
          ? "A estrutura de importação ainda não está disponível. Aplique a migration desta funcionalidade antes de usar a fila."
          : error?.message || "Não foi possível carregar a fila de importação.",
      );
      setKind("error");
    } finally {
      setLoading(false);
    }
  }, [authClient, userId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const uploadManifest = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setMessage("");
    setKind("info");
    if (!authClient || !userId) {
      setMessage("Entre com uma conta administrativa.");
      setKind("error");
      return;
    }
    setUploadBusy(true);
    let inserted = 0,
      duplicates = 0;
    try {
      if (file.size > 12 * 1024 * 1024)
        throw new Error("O manifesto excede o limite de 12 MB.");
      const manifest = JSON.parse(await file.text());
      if (
        manifest?.format !== "editalradar-exam-import-v1" ||
        !Array.isArray(manifest.imports) ||
        !manifest.imports.length
      ) {
        throw new Error(
          "Arquivo inválido: selecione um manifesto gerado pelo importador do EditalRadar.",
        );
      }
      if (manifest.imports.length > 300)
        throw new Error(
          "O manifesto excede o limite de 300 questões por envio.",
        );
      const meta = manifest.metadata || {};
      const qualityReview = manifest.qualityReview ?? null;
      if (
        qualityReview !== null &&
        (!qualityReview ||
          typeof qualityReview !== "object" ||
          Array.isArray(qualityReview) ||
          !["checks_passed", "attention_required"].includes(
            qualityReview.status,
          ) ||
          qualityReview.autoPublishAllowed !== false ||
          qualityReview.humanReviewRequired !== true ||
          !Array.isArray(qualityReview.flags) ||
          qualityReview.flags.length > 20 ||
          JSON.stringify(qualityReview).length > 50000 ||
          qualityReview.flags.some(
            (flag) =>
              !flag ||
              typeof flag !== "object" ||
              Array.isArray(flag) ||
              !/^[a-z0-9_]{1,64}$/.test(String(flag.code || "")) ||
              typeof flag.message !== "string" ||
              flag.message.length > 500,
          ))
      ) {
        throw new Error(
          "O relatório de qualidade do manifesto é inválido ou excede os limites permitidos.",
        );
      }
      const examYear = Number(meta.exam_year);
      const questionFormat = String(meta.question_format || "multiple_choice");
      if (!["multiple_choice", "true_false"].includes(questionFormat))
        throw new Error("Formato de questão inválido no manifesto.");
      if (
        !meta.board ||
        String(meta.board).trim().length < 2 ||
        String(meta.board).length > 80 ||
        !meta.exam_name ||
        String(meta.exam_name).trim().length < 2 ||
        String(meta.exam_name).length > 180 ||
        !Number.isInteger(examYear) ||
        examYear < 1900 ||
        examYear > 2200 ||
        !meta.discipline ||
        String(meta.discipline).trim().length < 2 ||
        String(meta.discipline).length > 100 ||
        !isTrustedOfficialUrl(meta.source_url) ||
        !isTrustedOfficialUrl(meta.exam_pdf_url)
      ) {
        throw new Error(
          "O manifesto precisa conter banca, concurso, ano, disciplina válidos e URLs HTTPS em domínios oficiais permitidos.",
        );
      }
      if (
        !/^[0-9a-f]{64}$/.test(String(manifest.source_document_sha256 || ""))
      ) {
        throw new Error("Hash SHA-256 do PDF ausente ou inválido.");
      }
      if (
        meta.rights_basis === "official_publication" &&
        meta.official_release_verified !== true
      ) {
        throw new Error(
          "A publicação oficial precisa estar confirmada nos metadados.",
        );
      }
      for (const item of manifest.imports) {
        if (
          !item ||
          typeof item.prompt !== "string" ||
          item.prompt.trim().length < 20 ||
          item.prompt.trim().length > 5000 ||
          !Array.isArray(item.options) ||
          item.options.length < 2 ||
          item.options.length > 6
        ) {
          throw new Error(
            "O manifesto contém enunciado ou alternativas fora do formato permitido; corrija o PDF ou refaça a extração.",
          );
        }
        const normalizedOptions = item.options.map((option) => ({
          id: String(option?.id || "").toLowerCase(),
          text: String(option?.text ?? ""),
        }));
        const optionIds = normalizedOptions
          .map((option) => option.id)
          .join(",");
        const expectedIds = normalizedOptions
          .map((_, index) => String.fromCharCode(97 + index))
          .join(",");
        const validMultipleChoice =
          questionFormat === "multiple_choice" && optionIds === expectedIds;
        const validTrueFalse =
          questionFormat === "true_false" &&
          optionIds === "c,e" &&
          normalizedOptions[0].text.toLocaleLowerCase("pt-BR") === "certo" &&
          normalizedOptions[1].text.toLocaleLowerCase("pt-BR") === "errado";
        if (
          normalizedOptions.some((option) => option.text.length < 2) ||
          (!validMultipleChoice && !validTrueFalse)
        ) {
          throw new Error(
            "Alternativas incompletas ou incompatíveis com o formato declarado no item " +
              (item.source_question_number || "?") +
              ".",
          );
        }
        if (!/^[0-9a-f]{64}$/.test(String(item.fingerprint || "")))
          throw new Error(
            "Fingerprint inválido no item " +
              (item.source_question_number || "?") +
              ".",
          );
        if (
          !Number.isInteger(Number(item.source_page)) ||
          Number(item.source_page) < 1 ||
          !Number.isInteger(Number(item.source_question_number)) ||
          Number(item.source_question_number) < 1
        ) {
          throw new Error("Página ou número original inválido no manifesto.");
        }
        if (
          ![
            "official_publication",
            "public_domain",
            "permission_granted",
            "cc_by",
            "cc_by_sa",
            "other_reviewed",
          ].includes(meta.rights_basis)
        ) {
          throw new Error(
            "Fundamento de reutilização não reconhecido no manifesto.",
          );
        }
        const row = {
          board: String(meta.board).trim(),
          exam_name: String(meta.exam_name).trim(),
          exam_year: Number(meta.exam_year),
          discipline: String(meta.discipline).trim(),
          topic: String(meta.topic || "A classificar").trim(),
          difficulty: ["Fácil", "Intermediária", "Avançada"].includes(
            meta.difficulty,
          )
            ? meta.difficulty
            : "Intermediária",
          question_format: questionFormat,
          role_name: String(meta.role_name || ""),
          source_url: meta.source_url,
          exam_pdf_url: meta.exam_pdf_url,
          source_document_sha256: manifest.source_document_sha256,
          source_page: Number(item.source_page),
          source_question_number: Number(item.source_question_number),
          prompt: item.prompt,
          options: normalizedOptions,
          suggested_answer: null,
          fingerprint: item.fingerprint,
          rights_basis: meta.rights_basis,
          official_release_verified: meta.official_release_verified === true,
          rights_holder: meta.rights_holder || null,
          license_proof_url: isHttps(meta.license_proof_url)
            ? meta.license_proof_url
            : null,
          source_terms_url: isHttps(meta.source_terms_url)
            ? meta.source_terms_url
            : null,
          source_restrictions: String(meta.source_restrictions || "").slice(
            0,
            2000,
          ),
          source_license: meta.source_license || null,
          source_attribution: meta.source_attribution || null,
          rights_review_status: "not_reviewed",
          quality_review: qualityReview,
          status: "pending",
          review_notes: [
            ...(Array.isArray(manifest.warnings) ? manifest.warnings : []),
            String(item.review_notes || ""),
          ]
            .join(" ")
            .slice(0, 4000),
          created_by: userId,
        };
        const { error } = await authClient
          .from("study_exam_question_imports")
          .insert(row);
        if (error?.code === "23505") {
          duplicates += 1;
          continue;
        }
        if (error) throw error;
        inserted += 1;
      }
      setMessage(
        "Importação de rascunhos concluída: " +
          inserted +
          " questão(ões) na fila e " +
          duplicates +
          " duplicada(s) ignorada(s). Nada foi publicado.",
      );
      setKind("success");
      await refresh();
    } catch (error) {
      setMessage(
        (error?.message || "Falha ao processar o manifesto.") +
          " " +
          (inserted
            ? "Itens já inseridos e mantidos na fila: " + inserted + "."
            : ""),
      );
      setKind("error");
    } finally {
      setUploadBusy(false);
    }
  };

  const publish = async (question) => {
    const questionId = String(question.id);
    const answer = answers[questionId] || "";
    const prompt = editedPrompts[questionId] ?? String(question.prompt ?? "");
    const options =
      editedOptions[questionId] ??
      (Array.isArray(question.options) ? question.options : []);
    const optionIds = options.map((option) =>
      String(option?.id || "").toLowerCase(),
    );
    const licenseStatus = RIGHTS_TO_LICENSE[question.rights_basis];
    if (
      prompt.trim().length < 20 ||
      prompt.length > 5000 ||
      options.length < 2 ||
      options.length > 6 ||
      options.some(
        (option) =>
          typeof option.text !== "string" || option.text.trim().length < 2,
      )
    ) {
      setMessage(
        "O texto corrigido precisa conter enunciado e todas as alternativas completas.",
      );
      setKind("error");
      return;
    }
    if (!confirmed[String(question.id)]) {
      setMessage("Confirme a conferência integral do PDF oficial.");
      setKind("error");
      return;
    }
    if (String(notes[String(question.id)] || "").trim().length < 80) {
      setMessage(
        "Registre ao menos 80 caracteres sobre a comparação literal do enunciado, de cada alternativa, dos elementos visuais e da fonte do gabarito.",
      );
      setKind("error");
      return;
    }
    if (
      question.source_page_images_complete !== true ||
      !Array.isArray(question.source_page_image_urls) ||
      question.source_page_image_urls.length === 0 ||
      question.source_page_image_urls.some((image) => !image.url || !image.path)
    ) {
      setMessage(
        "Todas as imagens originais das páginas da questão precisam estar disponíveis para conferência.",
      );
      setKind("error");
      return;
    }
    if (
      !/^[0-9a-f]{64}$/.test(String(question.source_document_sha256 || "")) ||
      !isHttps(question.exam_pdf_url)
    ) {
      setMessage("A origem do PDF não possui URL e SHA-256 válidos.");
      setKind("error");
      return;
    }
    if (
      !isHttps(question.gabarito_source_url) ||
      !/^[0-9a-f]{64}$/.test(String(question.gabarito_document_sha256 || ""))
    ) {
      setMessage(
        "O gabarito definitivo e seu hash oficial precisam estar disponíveis.",
      );
      setKind("error");
      return;
    }
    if (
      question.auto_validation_evidence?.answerKeyExtraction
        ?.requiresHumanReview === true &&
      !question.answer_key_cell_image_url
    ) {
      setMessage(
        "A imagem arquivada da página do gabarito não está disponível para conferência. Abra o PDF oficial e recarregue a fila antes de liberar.",
      );
      setKind("error");
      return;
    }
    if (!answer || !optionIds.includes(answer)) {
      setMessage(
        "Selecione o gabarito definitivo confirmado na publicação oficial.",
      );
      setKind("error");
      return;
    }
    if (String(question.suggested_answer || "").toUpperCase() === "ANULADA") {
      setMessage(
        "A questão está anulada no gabarito oficial. Ela não pode ser publicada como questão válida.",
      );
      setKind("error");
      return;
    }
    if (!licenseStatus) {
      setMessage(
        "O fundamento exige classificação jurídica adicional antes da publicação.",
      );
      setKind("error");
      return;
    }
    if (
      question.rights_basis !== "official_publication" ||
      question.official_release_verified !== true
    ) {
      setMessage(
        "A autopublicação exige prova oficial divulgada e direitos aprovados sob o fundamento de publicação oficial.",
      );
      setKind("error");
      return;
    }
    if (question.status === "quarantined") {
      setBusyId(String(question.id));
      setMessage("");
      try {
        const primaryImagePath =
          String(question.source_document_sha256 || "").toLowerCase() +
          "/page-" +
          String(question.source_page).padStart(4, "0") +
          ".jpg";
        const imagePaths = [
          primaryImagePath,
          ...question.source_page_image_urls
            .map((image) => String(image.path))
            .filter((path) => path !== primaryImagePath),
        ];
        const answerKeyReviewMarker =
          "[GABARITO_FINAL_SHA256:" +
          String(question.gabarito_document_sha256 || "").toLowerCase() +
          "] [GABARITO_FINAL_ANSWER:" +
          String(answer).toLowerCase() +
          "]";
        const remediationReviewNotes =
          String(notes[questionId] || "")
            .trim()
            .slice(0, 3600) +
          "\n" +
          answerKeyReviewMarker;
        const { data, error } = await authClient.rpc(
          "remediate_study_exam_question_import",
          {
            p_import_id: Number(question.id),
            p_prompt: prompt,
            p_options: options.map((option) => ({
              id: String(option.id || "").toLowerCase(),
              text: String(option.text || ""),
            })),
            p_answer: String(answer).toLowerCase(),
            p_explanation: String(explanations[questionId] || "").trim(),
            p_review_notes: remediationReviewNotes,
            p_source_page_image_paths: imagePaths,
            p_admin_confirmation: true,
          },
        );
        if (error) throw error;
        if (!data)
          throw new Error("A remediação não retornou a questão vinculada.");
        setMessage(
          "Remediação registrada com snapshot imutável e fingerprint recalculada. A questão voltou à fila pendente; atualize e registre a aprovação administrativa em uma segunda conferência. Ainda não foi publicada.",
        );
        setKind("success");
        await refresh();
      } catch (error) {
        setMessage(
          error?.message ||
            "Não foi possível registrar a remediação auditável.",
        );
        setKind("error");
      } finally {
        setBusyId("");
      }
      return;
    }
    setBusyId(String(question.id));
    setMessage("");
    try {
      const reviewNotes = String(notes[String(question.id)] || "").trim();
      if (reviewNotes.length < 80) {
        throw new Error(
          "Registre uma justificativa de pelo menos 80 caracteres para a conferência humana.",
        );
      }
      const normalizedOptions = options.map((option) => ({
        id: String(option?.id ?? "").toLowerCase(),
        text: String(option?.text ?? ""),
      }));
      const originalExtractionFingerprint = String(
        question.auto_validation_evidence?.originalExtractionFingerprint ||
          question.fingerprint ||
          "",
      ).toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(originalExtractionFingerprint)) {
        throw new Error(
          "A fingerprint original da extração não está disponível; a questão precisa ser reconciliada antes da aprovação.",
        );
      }
      const correctedFingerprint = await fingerprintOfficialExamQuestion(
        prompt,
        normalizedOptions,
      );
      const approvalPayload = {
        prompt,
        options: normalizedOptions,
        answer: String(answer).toLowerCase(),
        explanation: String(explanations[questionId] || "").trim(),
        answerKeyUrl: String(question.gabarito_source_url || ""),
        answerKeySha256: String(
          question.gabarito_document_sha256 || "",
        ).toLowerCase(),
        sourceDocumentSha256: String(
          question.source_document_sha256 || "",
        ).toLowerCase(),
        sourcePage: Number(question.source_page),
        sourceQuestionNumber: Number(question.source_question_number),
        board: String(question.board || ""),
        examName: String(question.exam_name || ""),
        examYear: Number(question.exam_year),
        originalExtractionFingerprint,
        correctedFingerprint,
        remediationAuditId:
          question.auto_validation_evidence?.remediationAuditId ?? null,
      };
      const contentJson = JSON.stringify(approvalPayload);
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(contentJson),
      );
      const contentSha256 = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
      // Keep the worker's legacy merge marker compatible; the append-only event
      // digest above remains the authoritative approval proof.
      const legacyContentJson = JSON.stringify({
        prompt,
        options: normalizedOptions,
        answer: String(answer).toLowerCase(),
        answerKeyUrl: approvalPayload.answerKeyUrl,
        answerKeySha256: approvalPayload.answerKeySha256,
      });
      const legacyDigest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(legacyContentJson),
      );
      const legacyContentSha256 = Array.from(
        new Uint8Array(legacyDigest),
        (byte) => byte.toString(16).padStart(2, "0"),
      ).join("");
      const attestedReviewNotes =
        reviewNotes + "\n[FIDELITY_SHA256:" + legacyContentSha256 + "]";
      const { data: approvalEventId, error } = await authClient.rpc(
        "approve_study_exam_question_import",
        {
          p_import_id: Number(question.id),
          p_content_json: contentJson,
          p_content_sha256: contentSha256,
          p_review_notes: attestedReviewNotes,
        },
      );
      if (error) throw error;
      if (!approvalEventId)
        throw new Error(
          "A aprovação humana não retornou o identificador do evento imutável.",
        );
      setRows((old) =>
        old.filter((item) => String(item.id) !== String(question.id)),
      );
      setMessage(
        "Aprovação humana append-only #" +
          approvalEventId +
          " registrada para a questão " +
          question.source_question_number +
          ". A publicação ainda depende da validação de servidor, do vínculo documental e do consumo único deste evento.",
      );
      setKind("success");
    } catch (error) {
      setMessage(
        error?.message ||
          "Não foi possível registrar a conferência integral do PDF.",
      );
      setKind("error");
    } finally {
      setBusyId("");
    }
  };

  const reject = async (question) => {
    setBusyId(String(question.id));
    setMessage("");
    try {
      const now = new Date().toISOString();
      const { error } = await authClient
        .from("study_exam_question_imports")
        .update({
          status: "rejected",
          rights_review_status: "restricted",
          reviewed_by: userId,
          reviewed_at: now,
          review_notes: String(
            notes[String(question.id)] ||
              "Reprovada na revisão administrativa.",
          ).slice(0, 4000),
          updated_at: now,
        })
        .eq("id", question.id)
        .eq("status", "pending");
      if (error) throw error;
      setRows((old) =>
        old.filter((item) => String(item.id) !== String(question.id)),
      );
      setMessage("Questão removida da fila de publicação.");
      setKind("success");
    } catch (error) {
      setMessage(error?.message || "Não foi possível reprovar o item.");
      setKind("error");
    } finally {
      setBusyId("");
    }
  };

  return (
    <section
      className="panel admin-panel official-exam-import-admin"
      aria-label="Importação de questões de provas oficiais"
    >
      <div className="admin-panel-heading">
        <div>
          <strong>Importar questões de provas oficiais</strong>
          <small>
            A ingestão publica automaticamente os itens sem divergências.
            Somente exceções ficam nesta fila para conferência do PDF, correção
            do texto ou gabarito e registro da evidência.
          </small>
        </div>
        <span className="discovery-status-pill">Fila de exceções</span>
      </div>
      <div className="question-ai-how">
        <strong>Fonte e fundamento</strong>
        <p>
          Use PDFs obtidos diretamente no site oficial da banca ou do órgão. A
          publicação oficial é registrada como fundamento possível, não como
          autorização universal para anexos de terceiros. Revise edital/termos,
          imagens incorporadas, retificações e gabarito antes de aprovar. Não
          copie conteúdo, comentários ou organização de agregadores.
        </p>
      </div>
      <div className="question-ai-form">
        <label>
          Manifesto JSON gerado pelo importador local
          <input
            type="file"
            accept=".json,application/json"
            onChange={uploadManifest}
            disabled={uploadBusy || !authClient || !userId}
          />
        </label>
        <div className="question-ai-form-footer">
          <small>
            Limite: 300 questões e 12 MB por manifesto. Esta fila recebe somente
            itens que não passaram pelos critérios de autopublicação.
          </small>
          <button
            type="button"
            className="detail-btn"
            onClick={() => refresh()}
            disabled={loading || uploadBusy}
          >
            {loading ? "Atualizando…" : "Atualizar fila"}
          </button>
        </div>
        {uploadBusy && (
          <p className="muted">
            Validando manifesto e registrando itens pendentes…
          </p>
        )}
      </div>
      {!tableReady && (
        <p className="auth-message error" role="alert">
          Aplique a migration
          supabase/migrations/20261126120000_official_exam_question_imports.sql
          antes de carregar a fila.
        </p>
      )}
      {rows.length > 0 && (
        <div className="question-ai-review-queue">
          <div className="question-ai-subheading">
            <strong>Exceções aguardando conferência</strong>
            <span>{rows.length}</span>
          </div>
          {rows.map((question) => {
            const options = Array.isArray(question.options)
              ? question.options
              : [];
            const correctionEvidence =
              question.auto_validation_evidence
                ?.sourceTranscriptionCorrection || null;
            const originalOcr = correctionEvidence?.originalOcr || null;
            const originalOcrOptions = Array.isArray(originalOcr?.options)
              ? originalOcr.options
              : [];
            return (
              <article className="question-ai-review-item" key={question.id}>
                <div className="question-ai-review-head">
                  <strong>
                    {question.board} · {question.exam_name} ·{" "}
                    {question.exam_year}
                  </strong>
                  <span>
                    Questão {question.source_question_number} · página{" "}
                    {question.source_page}
                  </span>
                </div>
                <div className="official-exam-meta">
                  <span>{question.discipline}</span>
                  <span>{question.topic}</span>
                  <span>{rightsLabel(question.rights_basis)}</span>
                </div>
                {correctionEvidence && (
                  <div
                    className="official-exam-quality-review warning"
                    role="status"
                  >
                    <strong>
                      Correção de transcrição com proveniência preservada
                    </strong>
                    <p>
                      PDF SHA-256:{" "}
                      <code>
                        {String(
                          correctionEvidence.proofSha256 || "não registrado",
                        )}
                      </code>{" "}
                      · página {Number(correctionEvidence.page) || "?"} ·
                      questão {Number(correctionEvidence.questionNumber) || "?"}
                    </p>
                    <p>
                      Fingerprint da extração original:{" "}
                      <code>
                        {String(
                          correctionEvidence.originalExtractionFingerprint ||
                            "não registrada",
                        )}
                      </code>
                    </p>
                    <p>
                      Fingerprint corrigida:{" "}
                      <code>
                        {String(
                          correctionEvidence.correctedFingerprint ||
                            "não registrada",
                        )}
                      </code>
                    </p>
                    <p>
                      SHA-256 do OCR original:{" "}
                      <code>
                        {String(
                          correctionEvidence.originalOcrSha256 ||
                            "não registrado",
                        )}
                      </code>{" "}
                      · SHA-256 da transcrição corrigida:{" "}
                      <code>
                        {String(
                          correctionEvidence.correctedPayloadSha256 ||
                            "não registrado",
                        )}
                      </code>
                    </p>
                    <details>
                      <summary>Consultar OCR original preservado</summary>
                      <p>
                        <strong>Enunciado extraído pelo OCR:</strong>
                      </p>
                      <pre
                        style={{
                          whiteSpace: "pre-wrap",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {String(
                          originalOcr?.prompt ||
                            "Enunciado original não disponível.",
                        )}
                      </pre>
                      {originalOcrOptions.length > 0 && (
                        <>
                          <p>
                            <strong>Alternativas extraídas pelo OCR:</strong>
                          </p>
                          <ol>
                            {originalOcrOptions.map((option, index) => (
                              <li key={String(option?.id || index)}>
                                <strong>
                                  {String(option?.id || "?").toUpperCase()}:
                                </strong>{" "}
                                {String(option?.text || "")}
                              </li>
                            ))}
                          </ol>
                        </>
                      )}
                    </details>
                    <small>
                      O enunciado e as alternativas editáveis nesta ficha
                      representam a versão corrigida. Compare ambas as versões
                      com a página original do PDF; esta evidência não substitui
                      a conferência humana.
                    </small>
                  </div>
                )}
                {question.quality_review && (
                  <div
                    className={
                      "official-exam-quality-review " +
                      (question.quality_review.status === "attention_required"
                        ? "warning"
                        : "success")
                    }
                    role="status"
                  >
                    <strong>
                      {question.quality_review.status === "attention_required"
                        ? "Revisão de qualidade necessária"
                        : "Verificações estruturais sem alertas"}
                    </strong>
                    <span>
                      {question.quality_review.flags.length} alerta(s) · revisão
                      humana obrigatória
                    </span>
                    {question.quality_review.flags.map((flag, index) => (
                      <div key={flag.code + "-" + index}>
                        <p>
                          <strong>{flag.code}:</strong> {flag.message}
                        </p>
                        {qualityFlagReferences(flag) && (
                          <small>{qualityFlagReferences(flag)}</small>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {Array.isArray(question.source_page_image_urls) &&
                  question.source_page_image_urls.map((image, index) => (
                    <figure
                      className="official-exam-page-preview"
                      key={image.path || index}
                    >
                      <a
                        href={image.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <img
                          src={image.url}
                          alt={"Página " + image.page + " da prova original"}
                          loading="lazy"
                          style={{
                            display: "block",
                            width: "100%",
                            maxWidth: "720px",
                            height: "auto",
                            margin: "0 auto",
                            border: "1px solid var(--border-color,#d8dce5)",
                            borderRadius: "8px",
                          }}
                        />
                      </a>
                      <figcaption>
                        Imagem original da página {image.page} · abra para
                        ampliar
                      </figcaption>
                    </figure>
                  ))}
                {question.auto_validation_evidence?.answerKeyExtraction
                  ?.requiresHumanReview === true &&
                  (() => {
                    const extraction =
                      question.auto_validation_evidence.answerKeyExtraction;
                    const cell = extraction.cellEvidence || {};
                    const section = extraction.section || {};
                    const boxLabel = (bbox) =>
                      bbox
                        ? Object.entries(bbox)
                            .map(
                              ([key, value]) =>
                                key + ": " + Number(value).toFixed(2),
                            )
                            .join(" · ")
                        : "coordenadas não disponíveis";
                    return (
                      <div
                        className="official-exam-quality-review warning"
                        role="status"
                      >
                        <strong>
                          Gabarito extraído por estrutura de tabela — revisão
                          obrigatória
                        </strong>
                        <p>
                          Resposta candidata:{" "}
                          <strong>
                            {String(cell.rawAnswerToken || "não identificada")}
                          </strong>{" "}
                          · normalização:{" "}
                          {String(cell.normalizedAnswer || "não disponível")}
                        </p>
                        <p>
                          Página oficial do gabarito:{" "}
                          {Number(cell.page) || "não identificada"} · tabela:{" "}
                          {String(cell.tableId || "não identificada")} · método:{" "}
                          {String(cell.flavor || "não identificado")}
                        </p>
                        <p>
                          Cargo: {String(section.role || "não identificado")} ·
                          caderno:{" "}
                          {String(section.bookletNumber || "não identificado")}{" "}
                          · turno: {String(section.shift || "não identificado")}
                        </p>
                        <small>
                          Célula do número da questão:{" "}
                          {boxLabel(cell.questionCellBBox)} · célula da
                          resposta: {boxLabel(cell.answerCellBBox)}
                        </small>
                        {question.answer_key_cell_image_url ? (
                          <figure className="official-exam-page-preview">
                            <a
                              href={question.answer_key_cell_image_url}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <img
                                src={question.answer_key_cell_image_url}
                                alt={
                                  "Página " +
                                  cell.page +
                                  " do gabarito oficial usada para localizar a resposta"
                                }
                                loading="lazy"
                                style={{
                                  display: "block",
                                  width: "100%",
                                  maxWidth: "720px",
                                  height: "auto",
                                  margin: "0 auto",
                                  border:
                                    "1px solid var(--border-color,#d8dce5)",
                                  borderRadius: "8px",
                                }}
                              />
                            </a>
                            <figcaption>
                              Página original do gabarito definitivo {cell.page}{" "}
                              · abra para ampliar e confira a célula indicada
                            </figcaption>
                          </figure>
                        ) : (
                          <p>
                            A imagem da página do gabarito não está disponível;
                            use o PDF oficial para conferência.
                          </p>
                        )}
                        <small>
                          Gabarito SHA-256:{" "}
                          {String(extraction.sourceSha256 || "não registrado")}{" "}
                          · Esta alternativa ainda não foi validada visualmente.
                        </small>
                      </div>
                    );
                  })()}
                <label>
                  Enunciado transcrito do PDF
                  <textarea
                    rows={5}
                    value={
                      editedPrompts[String(question.id)] ?? question.prompt
                    }
                    onChange={(event) =>
                      setEditedPrompts((old) => ({
                        ...old,
                        [String(question.id)]: event.target.value,
                      }))
                    }
                    maxLength={5000}
                  />
                </label>
                {options.length > 0 && (
                  <div className="official-exam-option-edits">
                    <strong>Alternativas (mantenha a ordem original)</strong>
                    {options.map((option, index) => (
                      <label key={option.id}>
                        {String(option.id).toUpperCase()} — alternativa{" "}
                        {index + 1}
                        <textarea
                          rows={2}
                          value={
                            (editedOptions[String(question.id)] ?? options)[
                              index
                            ]?.text ?? ""
                          }
                          onChange={(event) =>
                            setEditedOptions((old) => {
                              const current =
                                old[String(question.id)] ?? options;
                              const next = current.map((item, itemIndex) =>
                                itemIndex === index
                                  ? { ...item, text: event.target.value }
                                  : item,
                              );
                              return { ...old, [String(question.id)]: next };
                            })
                          }
                          maxLength={5000}
                        />
                      </label>
                    ))}
                  </div>
                )}
                {question.review_notes && (
                  <small>{question.review_notes}</small>
                )}
                <p>
                  <a
                    href={question.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Página oficial ↗
                  </a>{" "}
                  ·{" "}
                  <a
                    href={question.exam_pdf_url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    PDF original ↗
                  </a>
                  {question.gabarito_source_url && (
                    <>
                      {" "}
                      ·{" "}
                      <a
                        href={question.gabarito_source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Gabarito oficial ↗
                      </a>
                    </>
                  )}
                </p>
                <small>
                  PDF SHA-256:{" "}
                  {question.source_document_sha256 || "não registrado"} ·
                  Página: {question.source_page || "não identificada"} ·
                  Questão:{" "}
                  {question.source_question_number || "não identificada"}
                </small>
                <label>
                  Gabarito definitivo confirmado
                  <select
                    value={answers[String(question.id)] || ""}
                    onChange={(event) =>
                      setAnswers((old) => ({
                        ...old,
                        [String(question.id)]: event.target.value,
                      }))
                    }
                  >
                    <option value="">Selecione após conferir o gabarito</option>
                    {options.map((option) => (
                      <option
                        key={option.id}
                        value={String(option.id).toLowerCase()}
                      >
                        {String(option.id).toUpperCase()} — {option.text}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Justificativa do gabarito (opcional)
                  <textarea
                    rows={2}
                    value={explanations[String(question.id)] || ""}
                    onChange={(event) =>
                      setExplanations((old) => ({
                        ...old,
                        [String(question.id)]: event.target.value,
                      }))
                    }
                    maxLength={5000}
                  />
                </label>
                <label>
                  Observações da revisão
                  <textarea
                    rows={2}
                    value={notes[String(question.id)] || ""}
                    onChange={(event) =>
                      setNotes((old) => ({
                        ...old,
                        [String(question.id)]: event.target.value,
                      }))
                    }
                    maxLength={4000}
                  />
                </label>
                <label className="study-rights-confirm">
                  <input
                    type="checkbox"
                    checked={!!confirmed[String(question.id)]}
                    onChange={(event) =>
                      setConfirmed((old) => ({
                        ...old,
                        [String(question.id)]: event.target.checked,
                      }))
                    }
                  />
                  <span>
                    Comparei diretamente com os PDFs oficiais e conferi
                    integralmente a redação do enunciado, cada alternativa na
                    ordem original, pontuação, acentuação, símbolos, tabelas e
                    imagens. Quando houver extração estrutural, também conferi
                    visualmente a célula do gabarito indicada, incluindo página,
                    número da questão, resposta, coordenadas e símbolo original.
                    Confirmei a fonte do gabarito e os direitos de reutilização;
                    não usei OCR ou IA como substitutos dessa conferência.
                  </span>
                </label>
                {question.status === "quarantined" && (
                  <div
                    className="official-exam-quality-review warning"
                    role="alert"
                  >
                    <strong>
                      Quarentena ativa — questão fora do catálogo publicado
                    </strong>
                    <span>
                      A liberação permanece bloqueada até remediação histórica
                      auditável.
                    </span>
                  </div>
                )}
                <div className="question-ai-review-actions">
                  <button
                    type="button"
                    className="primary-btn"
                    disabled={
                      question.status === "quarantined" ||
                      busyId === String(question.id) ||
                      !confirmed[String(question.id)] ||
                      !answers[String(question.id)]
                    }
                    onClick={() => publish(question)}
                  >
                    {busyId === String(question.id)
                      ? "Registrando…"
                      : "Registrar conferência e liberar publicação"}
                  </button>
                  <button
                    type="button"
                    className="detail-btn"
                    disabled={busyId === String(question.id)}
                    onClick={() => reject(question)}
                  >
                    Reprovar
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {orphanQueueError && (
        <div className="official-exam-quality-review warning" role="alert">
          <strong>Fila de órfãs não verificada</strong>
          <p>{orphanQueueError}</p>
        </div>
      )}

      {manifestDriftError && (
        <p className="auth-message error" role="alert">
          {manifestDriftError}
        </p>
      )}
      {manifestDriftRows.length > 0 && (
        <div className="question-ai-review-queue">
          <div className="question-ai-subheading">
            <strong>
              Divergências entre questão armazenada e reextração em quarentena —
              conferência somente leitura
            </strong>
            <span>{manifestDriftRows.length}</span>
          </div>
          <div className="official-exam-quality-review warning" role="status">
            <strong>Não sincronizar automaticamente</strong>
            <p>
              A tela só compara registros com fingerprint em comum e igualdade
              explícita de hash do PDF, página, número original, banca, concurso
              e ano. Essa correspondência identifica o par de registros para
              revisão, mas não comprova que qualquer uma das duas versões de
              texto esteja fiel ao PDF. A versão da questão e a reextração do
              manifesto continuam não publicadas/em quarentena. Compare cada uma
              com o PDF oficial; não escolha a versão mais recente sem
              conferência visual e literal. Esta fila não altera enunciados,
              alternativas, gabaritos, fingerprints, status ou publicação.
            </p>
            <small>
              {manifestDriftRows.filter((item) => item.prompt_diff).length}{" "}
              divergências de enunciado ·{" "}
              {manifestDriftRows.filter((item) => item.options_diff).length}{" "}
              divergências de alternativas ·{" "}
              {
                manifestDriftRows.filter(
                  (item) => item.prompt_diff && item.options_diff,
                ).length
              }{" "}
              com ambos
            </small>
          </div>
          {manifestDriftRows.slice(0, driftVisibleCount).map((item) => {
            const renderOptions = (options) =>
              (Array.isArray(options) ? options : []).map((option, index) => (
                <p key={String(option?.id || index) + "-" + index}>
                  <strong>
                    {String(
                      option?.id || String.fromCharCode(97 + index),
                    ).toUpperCase()}
                    .
                  </strong>{" "}
                  {String(option?.text || "")}
                </p>
              ));
            return (
              <article
                className="question-ai-review-item"
                key={"manifest-drift-" + item.id}
              >
                <div className="question-ai-review-head">
                  <strong>
                    {item.board} · {item.exam_name} · {item.exam_year}
                  </strong>
                  <span>
                    Questão #{item.id} · importação #{item.import_id} · nº{" "}
                    {item.source_question_number ?? "não informado"} · página{" "}
                    {item.source_page ?? "não informada"}
                  </span>
                </div>
                <div className="official-exam-meta">
                  <span>Questão existente: não publicada · manual_review</span>
                  <span>Manifesto: {item.manifest_status}</span>
                  <span>
                    {item.classification === "prompt_and_options_differ"
                      ? "Enunciado e alternativas diferem"
                      : item.prompt_diff
                        ? "Enunciado difere"
                        : "Alternativas diferem"}
                  </span>
                </div>
                {item.source_page_image_url ? (
                  <figure className="official-exam-page-preview">
                    <a
                      href={item.source_page_image_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <img
                        src={item.source_page_image_url}
                        alt={
                          "Página original " +
                          item.source_page +
                          " da prova oficial"
                        }
                        loading="lazy"
                        style={{
                          display: "block",
                          width: "100%",
                          maxWidth: "720px",
                          height: "auto",
                          margin: "0 auto",
                          border: "1px solid var(--border-color,#d8dce5)",
                          borderRadius: "8px",
                        }}
                      />
                    </a>
                    <figcaption>
                      Página original {item.source_page} · abra para ampliar e
                      compare as duas versões
                    </figcaption>
                  </figure>
                ) : (
                  <p className="muted">
                    Imagem arquivada desta página não disponível; use o PDF
                    oficial registrado.
                  </p>
                )}
                <div className="official-exam-quality-review warning">
                  <strong>
                    Versão atualmente armazenada em study_questions
                  </strong>
                  <p>
                    <strong>Enunciado</strong>
                  </p>
                  <blockquote>
                    {item.question_prompt || "Enunciado ausente"}
                  </blockquote>
                  <strong>Alternativas na ordem armazenada</strong>
                  {renderOptions(item.question_options)}
                  <small>
                    Última atualização:{" "}
                    {item.question_updated_at || "não registrada"}
                  </small>
                </div>
                <div className="official-exam-quality-review warning">
                  <strong>
                    Versão extraída no manifesto #{item.import_id}
                  </strong>
                  <p>
                    <strong>Enunciado</strong>
                  </p>
                  <blockquote>
                    {item.manifest_prompt || "Enunciado ausente"}
                  </blockquote>
                  <strong>Alternativas na ordem do manifesto</strong>
                  {renderOptions(item.manifest_options)}
                  <small>
                    Última atualização:{" "}
                    {item.manifest_updated_at || "não registrada"}
                  </small>
                </div>
                {isTrustedOfficialUrl(item.source_url) && (
                  <p>
                    <a
                      href={item.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Abrir PDF oficial registrado ↗
                    </a>
                  </p>
                )}
                <small>
                  PDF SHA-256: {item.source_document_sha256} · Fingerprint
                  comum: {item.source_fingerprint} · Comparação exata de
                  texto/JSON; esta classificação não valida fidelidade ao PDF.
                </small>
                <p className="muted">
                  Nenhuma das versões é escolhida ou aplicada automaticamente. A
                  conferência deve usar o PDF e o gabarito oficial; alterações
                  exigem revisão própria.
                </p>
              </article>
            );
          })}
          {driftVisibleCount < manifestDriftRows.length && (
            <button
              type="button"
              className="detail-btn"
              onClick={() =>
                setDriftVisibleCount((value) =>
                  Math.min(value + 20, manifestDriftRows.length),
                )
              }
            >
              Carregar mais divergências (
              {manifestDriftRows.length - driftVisibleCount} restantes)
            </button>
          )}
        </div>
      )}
      {manifestDriftVerified &&
        manifestDriftRows.length === 0 &&
        !manifestDriftError && (
          <p className="muted">
            Nenhuma divergência exata de enunciado ou alternativas entre
            questões em revisão e manifests em quarentena.
          </p>
        )}
      {orphanRows.length > 0 && (
        <div className="question-ai-review-queue">
          <div className="question-ai-subheading">
            <strong>
              Questões oficiais sem manifesto correspondente — conferência
              somente leitura
            </strong>
            <span>{orphanRows.length}</span>
          </div>
          <div className="official-exam-quality-review warning" role="status">
            <strong>Associação manual obrigatória</strong>
            <p>
              Estes registros existem em study_questions, mas não têm
              fingerprint correspondente em study_exam_question_imports. A
              semelhança de hash, página, banca ou concurso é apenas uma
              candidata: não associe automaticamente. Compare enunciado,
              alternativas, numeração, elementos visuais e gabarito no PDF
              oficial. Esta seção não altera registros, não revela respostas e
              não oferece publicação.
            </p>
            {orphanQueueVerified ? (
              <small>
                {orphanRows.filter((item) => item.has_answer === false).length}{" "}
                sem linha de resposta ·{" "}
                {orphanRows.filter((item) => item.has_answer === true).length}{" "}
                com linha de resposta (conteúdo não exibido).
              </small>
            ) : (
              <small>
                A presença de linha de resposta não pôde ser verificada nesta
                atualização.
              </small>
            )}
          </div>
          {orphanRows.map((question) => {
            const options = Array.isArray(question.options)
              ? question.options
              : [];
            return (
              <article
                className="question-ai-review-item"
                key={"orphan-" + question.id}
              >
                <div className="question-ai-review-head">
                  <strong>
                    {question.board} · {question.exam_name} ·{" "}
                    {question.exam_year}
                  </strong>
                  <span>
                    Questão #{question.id} · nº original{" "}
                    {question.source_question_number ?? "não informado"} ·
                    página {question.source_page ?? "não informada"}
                  </span>
                </div>
                <div className="official-exam-meta">
                  <span>
                    {question.discipline || "Disciplina não informada"}
                  </span>
                  <span>{question.topic || "Assunto não informado"}</span>
                  <span>Manual review · não publicada</span>
                </div>
                {question.source_page_image_url ? (
                  <figure className="official-exam-page-preview">
                    <a
                      href={question.source_page_image_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <img
                        src={question.source_page_image_url}
                        alt={
                          "Página original " +
                          question.source_page +
                          " da prova oficial"
                        }
                        loading="lazy"
                        style={{
                          display: "block",
                          width: "100%",
                          maxWidth: "720px",
                          height: "auto",
                          margin: "0 auto",
                          border: "1px solid var(--border-color,#d8dce5)",
                          borderRadius: "8px",
                        }}
                      />
                    </a>
                    <figcaption>
                      Imagem arquivada da página original {question.source_page}{" "}
                      · abra para ampliar
                    </figcaption>
                  </figure>
                ) : (
                  <p className="muted">
                    Imagem arquivada da página não disponível. Use o PDF oficial
                    para a comparação visual.
                  </p>
                )}
                <p>
                  <strong>
                    Enunciado armazenado (não editável nesta fila)
                  </strong>
                </p>
                <blockquote>{question.prompt}</blockquote>
                {options.length > 0 && (
                  <div className="official-exam-option-edits">
                    <strong>Alternativas armazenadas na ordem atual</strong>
                    {options.map((option, index) => (
                      <p key={option.id || index}>
                        <strong>
                          {String(
                            option?.id || String.fromCharCode(97 + index),
                          ).toUpperCase()}
                          .
                        </strong>{" "}
                        {String(option?.text || "")}
                      </p>
                    ))}
                  </div>
                )}
                {isTrustedOfficialUrl(question.source_url) && (
                  <p>
                    <a
                      href={question.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Abrir fonte oficial registrada ↗
                    </a>
                  </p>
                )}
                <small>
                  PDF SHA-256:{" "}
                  {question.source_document_sha256 || "não registrado"} ·
                  Fingerprint: {question.source_fingerprint || "não registrado"}{" "}
                  · Manifestos na mesma página: {question.page_candidate_count}{" "}
                  · Candidatas com banca/concurso/ano iguais:{" "}
                  {question.metadata_candidate_count} · Candidatas com mesmo
                  número: {question.exact_locator_candidate_count}
                </small>
                {question.candidates.length > 0 && (
                  <div className="official-exam-quality-review warning">
                    <strong>
                      Importações candidatas na mesma página — não associadas
                    </strong>
                    <ul>
                      {question.candidates.map((candidate) => (
                        <li key={candidate.import_id}>
                          Importação #{candidate.import_id} · nº original{" "}
                          {candidate.source_question_number ?? "não informado"}{" "}
                          · status {candidate.status}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {!question.has_answer && orphanQueueVerified ? (
                  <p className="auth-message error" role="status">
                    Não há linha de gabarito registrada para este ID. Não
                    inferir nem completar a resposta.
                  </p>
                ) : question.has_answer ? (
                  <p className="muted">
                    Há uma linha de resposta armazenada; o conteúdo não é
                    exibido nesta fila. O gabarito deve ser comparado com a
                    fonte oficial.
                  </p>
                ) : (
                  <p className="muted">
                    A existência de gabarito não foi verificada.
                  </p>
                )}
                <div className="official-exam-quality-review warning">
                  <strong>Classificação: {question.classification}</strong>
                  <p>
                    Este registro permanece não publicado. A revisão exige
                    comparação literal com o PDF e o gabarito oficial; esta tela
                    não cria vínculo nem altera texto, alternativas, resposta ou
                    status.
                  </p>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {!rows.length && tableReady && (
        <p className="muted">
          Nenhuma questão pendente ou em quarentena para revisão.
        </p>
      )}
      {message && (
        <p className={"auth-message " + kind} role="status">
          {message}
        </p>
      )}
      <p className="study-disclaimer">
        O gabarito não é inferido pelo OCR. Questões com elementos visuais
        exigem inspeção do PDF. A publicação automática é o padrão para itens
        sem divergências. A fila manual recebe apenas exceções; após correção e
        conferência humana, o worker publica somente se os hashes da fonte, do
        conteúdo e do gabarito continuarem válidos.
      </p>
    </section>
  );
}

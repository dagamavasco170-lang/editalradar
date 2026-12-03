-- Relink official proof-page images that were uploaded after the original
-- backfill migration ran. This is safe to re-run: it only fills NULL paths
-- when the exact SHA-256/page object already exists in the private bucket.
--
-- No question text, answer, review state, publication flag, or rights status
-- is changed by this migration.

UPDATE public.study_exam_question_imports AS i
SET source_page_image_path =
      i.source_document_sha256 || '/page-' || lpad(i.source_page::text, 4, '0') || '.jpg',
    updated_at = now()
FROM storage.objects AS o
WHERE i.source_page_image_path IS NULL
  AND i.source_document_sha256 ~ '^[a-f0-9]{64}$'
  AND i.source_page BETWEEN 1 AND 120
  AND o.bucket_id = 'official-exam-question-images'
  AND o.name = i.source_document_sha256 || '/page-' || lpad(i.source_page::text, 4, '0') || '.jpg';

-- Link question rows independently of manifest status. This also covers
-- manually reviewed/orphaned imports whose document hash and physical page
-- still identify an existing original page image unambiguously.
UPDATE public.study_questions AS q
SET source_page_image_path =
      q.source_document_sha256 || '/page-' || lpad(q.source_page::text, 4, '0') || '.jpg',
    updated_at = now()
FROM storage.objects AS o
WHERE q.origin = 'exam_import'
  AND q.source_page_image_path IS NULL
  AND q.source_document_sha256 ~ '^[a-f0-9]{64}$'
  AND q.source_page BETWEEN 1 AND 120
  AND o.bucket_id = 'official-exam-question-images'
  AND o.name = q.source_document_sha256 || '/page-' || lpad(q.source_page::text, 4, '0') || '.jpg';

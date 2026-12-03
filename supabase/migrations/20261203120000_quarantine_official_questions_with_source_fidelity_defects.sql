-- Keep source-backed questions out of the public study catalog until their
-- transcription/context has been corrected against the exact official PDF.
-- Original prompt/options and prior repair backups are deliberately preserved.

CREATE TEMP TABLE _official_question_quarantine_targets (
  source_url text NOT NULL,
  source_document_sha256 text NOT NULL,
  source_page integer NOT NULL,
  source_question_number integer NOT NULL,
  reason text NOT NULL,
  PRIMARY KEY (source_url, source_document_sha256, source_page, source_question_number)
) ON COMMIT DROP;

INSERT INTO _official_question_quarantine_targets (
  source_url,
  source_document_sha256,
  source_page,
  source_question_number,
  reason
)
VALUES
  -- DATAPREV: misplaced attribution, residual extraction glyphs, contaminated
  -- option E, missing shared text, and missing image/cartoon context.
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 2, 2,
   'Atribuição bibliográfica da questão 4 foi deslocada para o enunciado da questão 2.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 2, 4,
   'Atribuição bibliográfica exibida após o texto da questão 4 não foi associada ao enunciado.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 2, 5,
   'Alternativa E contém caractere residual de extração ausente no PDF visual.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 3, 8,
   'Alternativa E absorveu rodapé, marcador de contexto e texto de apoio das questões seguintes.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 3, 9,
   'Questão depende de texto de apoio compartilhado que não está associado ao registro.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 3, 10,
   'Alternativa E absorveu texto de apoio das questões 11 e 12; o contexto da questão 10 está ausente.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 3, 11,
   'Questão depende de texto de apoio compartilhado que não está associado ao registro.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 3, 12,
   'Questão depende de texto de apoio compartilhado e alternativa E contém caractere residual de extração.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 4, 13,
   'Questão depende do Texto I compartilhado, não associado ao registro.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 4, 14,
   'Questão depende do Texto I compartilhado, não associado ao registro.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 4, 15,
   'Questão depende do Texto I compartilhado, não associado ao registro.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 4, 16,
   'Questão depende do Texto I compartilhado, não associado ao registro.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 4, 17,
   'Questão depende do Texto I compartilhado, não associado ao registro.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 4, 18,
   'Questão depende do Texto I compartilhado e alternativa E contém caractere residual de extração.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 5, 19,
   'Alternativa E absorveu marcador READ TEXT II e URL da imagem; contexto visual não está associado.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 5, 20,
   'Questão depende da figura Pros and Cons of Cloud Computing, não associada ao registro.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 5, 21,
   'Alternativa E absorveu marcador READ TEXT III e URL do cartoon; recurso visual não está associado.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 5, 22,
   'Questão depende do cartoon da página, não associado ao registro.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 5, 23,
   'Questão depende do cartoon da página, não associado ao registro.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 5, 24,
   'Questão depende do cartoon da página e alternativa E contém caractere residual de extração.'),
  -- Additional DATAPREV: page headers/footers and extraction glyphs were appended to option E.
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 6, 27,
   'Alternativa E absorveu o cabeçalho/rodapé do caderno DATAPREV.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 6, 29,
   'Alternativa E contém caractere residual de extração ausente no PDF visual.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 7, 31,
   'Alternativa E absorveu o cabeçalho/rodapé do caderno DATAPREV.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 7, 34,
   'Alternativa E contém caractere residual de extração ausente no PDF visual.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 8, 35,
   'Alternativa E absorveu cabeçalho do caderno e título da seção seguinte.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 8, 36,
   'Alternativa E contém caractere residual de extração ausente no PDF visual.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 9, 37,
   'Alternativa E absorveu o cabeçalho/rodapé do caderno DATAPREV.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 9, 38,
   'Alternativa E contém caractere residual de extração ausente no PDF visual.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 10, 39,
   'Alternativa E absorveu o cabeçalho/rodapé do caderno DATAPREV.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 10, 40,
   'Alternativa E contém caractere residual de extração ausente no PDF visual.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 11, 42,
   'Alternativa E absorveu o cabeçalho/rodapé do caderno DATAPREV.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 11, 45,
   'Alternativa E absorveu o cabeçalho/rodapé do caderno DATAPREV.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 12, 47,
   'Alternativa E absorveu o cabeçalho/rodapé do caderno DATAPREV.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 12, 51,
   'Alternativa E contém caractere residual de extração ausente no PDF visual.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 13, 54,
   'Alternativa E absorveu o cabeçalho/rodapé do caderno DATAPREV.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 13, 58,
   'Alternativa E contém caractere residual de extração ausente no PDF visual.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 14, 61,
   'Alternativa E absorveu o cabeçalho/rodapé do caderno DATAPREV.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 14, 64,
   'Alternativa E contém caractere residual de extração ausente no PDF visual.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 15, 67,
   'Alternativa E absorveu o cabeçalho/rodapé do caderno DATAPREV.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
   '2f5f68c6a7d0ac8751f7744526a0ba54fff9fdd9d4d8b060810cff78a4d5926c', 15, 70,
   'Alternativa E contém caractere residual de extração ausente no PDF visual.'),
  -- TCE-PE: section headings were concatenated to option E.
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-controle-externo-contas-publicascns101-tipo-1.pdf',
   '146988519185ab80b1dc37b5d5f80109ba5b135916336a962b67f114d99e74c2', 4, 9,
   'Alternativa E termina com o cabeçalho de seção Administração Pública.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-controle-externo-contas-publicascns101-tipo-1.pdf',
   '146988519185ab80b1dc37b5d5f80109ba5b135916336a962b67f114d99e74c2', 4, 12,
   'Alternativa E termina com o cabeçalho de seção Controle Externo.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-controle-externo-contas-publicascns101-tipo-1.pdf',
   '146988519185ab80b1dc37b5d5f80109ba5b135916336a962b67f114d99e74c2', 5, 14,
   'Alternativa E termina com o cabeçalho de seção Noções de Contabilidade Pública.'),
  ('https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-controle-externo-contas-publicascns101-tipo-1.pdf',
   '146988519185ab80b1dc37b5d5f80109ba5b135916336a962b67f114d99e74c2', 7, 25,
   'Alternativa E termina com o cabeçalho de seção Direito Administrativo.');

DO $$
DECLARE
  matched_count integer;
  expected_count integer;
BEGIN
  SELECT count(*) INTO expected_count
  FROM _official_question_quarantine_targets;

  SELECT count(DISTINCT q.id) INTO matched_count
  FROM public.study_questions q
  JOIN _official_question_quarantine_targets t
    ON q.source_url = t.source_url
   AND q.source_document_sha256 = t.source_document_sha256
   AND q.source_page = t.source_page
   AND q.source_question_number = t.source_question_number
  JOIN public.study_exam_question_imports m
    ON m.published_question_id = q.id
   AND m.status = 'published'
  WHERE q.origin = 'exam_import'
    AND q.published = true
    AND q.review_status = 'auto_approved';

  IF matched_count > 0 AND matched_count <> expected_count THEN
    RAISE EXCEPTION
      'Expected % published official questions for quarantine, found %. Stop and reconcile production state before applying.',
      expected_count,
      matched_count;
  END IF;
END;
$$;

UPDATE public.study_questions q
SET
  published = false,
  review_status = 'manual_review',
  updated_at = now()
FROM _official_question_quarantine_targets t
WHERE q.origin = 'exam_import'
  AND q.published = true
  AND q.review_status = 'auto_approved'
  AND q.source_url = t.source_url
  AND q.source_document_sha256 = t.source_document_sha256
  AND q.source_page = t.source_page
  AND q.source_question_number = t.source_question_number;

UPDATE public.study_exam_question_imports m
SET
  status = 'quarantined',
  review_notes = concat_ws(
    E'\n',
    NULLIF(m.review_notes, ''),
    'QUARANTINE 2026-12-03: ' || t.reason
      || ' Source PDF SHA-256: ' || t.source_document_sha256
      || '; página ' || t.source_page
      || '; questão ' || t.source_question_number
      || '. Conteúdo original preservado para revisão; não republicar sem confronto com o PDF.'
  ),
  updated_at = now()
FROM public.study_questions q
JOIN _official_question_quarantine_targets t
  ON q.source_url = t.source_url
 AND q.source_document_sha256 = t.source_document_sha256
 AND q.source_page = t.source_page
 AND q.source_question_number = t.source_question_number
WHERE m.published_question_id = q.id
  AND m.status = 'published'
  AND q.origin = 'exam_import'
  AND q.published = false
  AND q.review_status = 'manual_review';

DROP TABLE _official_question_quarantine_targets;

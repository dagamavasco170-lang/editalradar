-- Regression guard for the first verified PCPR Tipo 1 explanation backfill.
-- The CI migration replay database may not contain production question rows;
-- when the source PDF is present, assert the exact post-migration scope.
begin;

select plan(8);

select ok(
    not exists (
        select 1
        from public.study_questions
        where source_url =
            'https://conhecimento.fgv.br/sites/default/files/concursos/'
            || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
            and source_document_sha256 =
            'bfaac1a1dd1bb300d9c2efde0518919c3db64b3e61d9e7d90de4c3c6f8fa0041'
    )
    or (
        select count(*) = 30
        from public.study_questions as questions
        inner join public.study_question_answers as answers
            on answers.question_id = questions.id
        where questions.source_url =
            'https://conhecimento.fgv.br/sites/default/files/concursos/'
            || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
            and questions.source_document_sha256 =
            'bfaac1a1dd1bb300d9c2efde0518919c3db64b3e61d9e7d90de4c3c6f8fa0041'
            and questions.source_question_number in (
                1, 2, 4, 6, 7, 8, 10, 11, 14, 15,
                16, 17, 18, 19, 20, 22, 23, 24, 26, 27,
                28, 29, 31, 33, 34, 35, 37, 38, 39, 40
            )
            and questions.published = false
            and questions.review_status = 'manual_review'
            and answers.explanation not ilike
                'Gabarito definitivo publicado pela banca organizadora.%'
    ),
    'backfills exactly the 30 intended explanations without publishing unreviewed questions'
);

select ok(
    not exists (
        select 1
        from public.study_questions
        where source_url =
            'https://conhecimento.fgv.br/sites/default/files/concursos/'
            || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
            and source_document_sha256 =
            'bfaac1a1dd1bb300d9c2efde0518919c3db64b3e61d9e7d90de4c3c6f8fa0041'
            and source_question_number not in (
                1, 2, 4, 6, 7, 8, 10, 11, 14, 15,
                16, 17, 18, 19, 20, 22, 23, 24, 26, 27,
                28, 29, 31, 33, 34, 35, 37, 38, 39, 40
            )
            and published = true
    ),
    'does not publish questions outside the target batch'
);

select ok(
    not exists (
        select 1
        from public.study_questions as questions
        inner join public.study_question_answers as answers
            on answers.question_id = questions.id
        where questions.source_url =
            'https://conhecimento.fgv.br/sites/default/files/concursos/'
            || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
            and questions.source_document_sha256 =
            'bfaac1a1dd1bb300d9c2efde0518919c3db64b3e61d9e7d90de4c3c6f8fa0041'
            and questions.source_question_number in (
                1, 2, 4, 6, 7, 8, 10, 11, 14, 15,
                16, 17, 18, 19, 20, 22, 23, 24, 26, 27,
                28, 29, 31, 33, 34, 35, 37, 38, 39, 40
            )
            and answers.explanation ilike
                'Gabarito definitivo publicado pela banca organizadora.%'
    ),
    'the selected batch has no generic answer-key placeholder explanations'
);

select ok(
    not exists (
        select 1
        from public.study_questions as questions
        where questions.source_url =
            'https://conhecimento.fgv.br/sites/default/files/concursos/'
            || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
            and questions.source_document_sha256 =
            'bfaac1a1dd1bb300d9c2efde0518919c3db64b3e61d9e7d90de4c3c6f8fa0041'
            and questions.source_question_number in (
                1, 2, 4, 6, 7, 8, 10, 11, 14, 15,
                16, 17, 18, 19, 20, 22, 23, 24, 26, 27,
                28, 29, 31, 33, 34, 35, 37, 38, 39, 40
            )
            and (
                questions.source_fingerprint is null
                or questions.source_page is null
                or questions.source_page_image_path is null
                or not exists (
                    select 1
                    from storage.objects as images
                    where images.bucket_id =
                        'official-exam-question-images'
                        and images.name =
                            questions.source_page_image_path
                )
            )
    ),
    'every selected question retains its source page and image evidence'
);

select ok(
    not exists (
        select 1
        from public.study_questions as questions
        inner join public.study_question_answers as answers
            on answers.question_id = questions.id
        where questions.source_url =
            'https://conhecimento.fgv.br/sites/default/files/concursos/'
            || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
            and questions.source_document_sha256 =
            'bfaac1a1dd1bb300d9c2efde0518919c3db64b3e61d9e7d90de4c3c6f8fa0041'
            and questions.source_question_number in (
                1, 2, 4, 6, 7, 8, 10, 11, 14, 15,
                16, 17, 18, 19, 20, 22, 23, 24, 26, 27,
                28, 29, 31, 33, 34, 35, 37, 38, 39, 40
            )
            and lower(answers.answer) <> case
                questions.source_question_number
                when 1 then 'd'
                when 2 then 'b'
                when 4 then 'e'
                when 6 then 'b'
                when 7 then 'd'
                when 8 then 'e'
                when 10 then 'a'
                when 11 then 'd'
                when 14 then 'd'
                when 15 then 'b'
                when 16 then 'b'
                when 17 then 'c'
                when 18 then 'a'
                when 19 then 'c'
                when 20 then 'a'
                when 22 then 'e'
                when 23 then 'c'
                when 24 then 'e'
                when 26 then 'd'
                when 27 then 'c'
                when 28 then 'b'
                when 29 then 'a'
                when 31 then 'a'
                when 33 then 'd'
                when 34 then 'e'
                when 35 then 'd'
                when 37 then 'd'
                when 38 then 'b'
                when 39 then 'b'
                when 40 then 'e'
            end
    ),
    'selected answer keys match the definitive key used by the migration'
);


select ok(
    not exists (
        select 1
        from public.study_questions
        where source_url =
            'https://conhecimento.fgv.br/sites/default/files/concursos/'
            || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
            and source_document_sha256 =
            'bfaac1a1dd1bb300d9c2efde0518919c3db64b3e61d9e7d90de4c3c6f8fa0041'
    )
    or (
        select count(*) = 30
        from public.study_questions as questions
        inner join public.study_exam_question_imports as imports
            on imports.published_question_id = questions.id
        where questions.source_url =
            'https://conhecimento.fgv.br/sites/default/files/concursos/'
            || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
            and questions.source_document_sha256 =
            'bfaac1a1dd1bb300d9c2efde0518919c3db64b3e61d9e7d90de4c3c6f8fa0041'
            and questions.source_question_number in (
                1, 2, 4, 6, 7, 8, 10, 11, 14, 15,
                16, 17, 18, 19, 20, 22, 23, 24, 26, 27,
                28, 29, 31, 33, 34, 35, 37, 38, 39, 40
            )
            and imports.status = 'quarantined'
            and imports.reviewed_by is null
    ),
    'all 30 linked import records remain quarantined without a fabricated human reviewer'
);

select ok(
    not exists (
        select 1
        from public.study_questions
        where source_url =
            'https://conhecimento.fgv.br/sites/default/files/concursos/'
            || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
            and source_document_sha256 =
            'bfaac1a1dd1bb300d9c2efde0518919c3db64b3e61d9e7d90de4c3c6f8fa0041'
            and (
                published = true
                or review_status <> 'manual_review'
            )
    ),
    'all 100 PCPR Tipo 1 rows remain unpublished and in manual review pending human approval'
);

select ok(
    not exists (
        select 1
        from public.study_questions as questions
        inner join public.study_question_answers as answers
            on answers.question_id = questions.id
        where questions.source_url =
            'https://conhecimento.fgv.br/sites/default/files/concursos/'
            || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
            and questions.source_document_sha256 =
            'bfaac1a1dd1bb300d9c2efde0518919c3db64b3e61d9e7d90de4c3c6f8fa0041'
            and questions.source_question_number = 1
            and (
                answers.explanation not like '%funciona e apresenta sinais%'
                or answers.explanation not like '%Em seguida, a lista de dicas%'
            )
    ),
    'rendered explanation fragments preserve word boundaries and spaces'
);

select finish();
rollback;

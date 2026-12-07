-- Regression guard for the verified PCPR Tipo 1 explanation backfill.
begin;

create temporary table _pcpr_source_rows as
select
    question_row.id,
    question_row.source_question_number,
    question_row.published,
    question_row.review_status,
    question_row.source_fingerprint,
    question_row.source_page,
    question_row.source_page_image_path,
    answer_row.answer,
    answer_row.explanation,
    import_row.status as import_status,
    import_row.reviewed_by
from public.study_questions as question_row
left join public.study_question_answers as answer_row
    on question_row.id = answer_row.question_id
left join public.study_exam_question_imports as import_row
    on question_row.id = import_row.published_question_id
where
    question_row.source_url
    = 'https://conhecimento.fgv.br/sites/default/files/concursos/'
    || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
    and question_row.source_document_sha256
    = 'bfaac1a1dd1bb300d9c2efde0518919c3db64b3e61d9e7d90de4c3c6f8fa0041';

select plan(8);

select ok(
    not exists (
        select 1
        from _pcpr_source_rows
    )
    or (
        select count(*) = 30
        from _pcpr_source_rows
        where source_question_number in (
            1, 2, 4, 6, 7, 8, 10, 11, 14, 15,
            16, 17, 18, 19, 20, 22, 23, 24, 26, 27,
            28, 29, 31, 33, 34, 35, 37, 38, 39, 40
        )
        and published = false
        and review_status = 'manual_review'
        and explanation not ilike
        'Gabarito definitivo publicado pela banca organizadora.%'
    ),
    'backfills exactly 30 explanations without publishing unreviewed items'
);

select ok(
    not exists (
        select 1
        from _pcpr_source_rows
        where source_question_number not in (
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
        from _pcpr_source_rows
        where source_question_number in (
            1, 2, 4, 6, 7, 8, 10, 11, 14, 15,
            16, 17, 18, 19, 20, 22, 23, 24, 26, 27,
            28, 29, 31, 33, 34, 35, 37, 38, 39, 40
        )
        and explanation ilike
        'Gabarito definitivo publicado pela banca organizadora.%'
    ),
    'target explanations no longer use generic answer-key placeholders'
);

select ok(
    not exists (
        select 1
        from _pcpr_source_rows as question_row
        where question_row.source_question_number in (
            1, 2, 4, 6, 7, 8, 10, 11, 14, 15,
            16, 17, 18, 19, 20, 22, 23, 24, 26, 27,
            28, 29, 31, 33, 34, 35, 37, 38, 39, 40
        )
        and (
            question_row.source_fingerprint is null
            or question_row.source_page is null
            or question_row.source_page_image_path is null
            or not exists (
                select 1
                from storage.objects as image_row
                where
                    image_row.bucket_id
                        = 'official-exam-question-images'
                    and image_row.name
                    = question_row.source_page_image_path
            )
        )
    ),
    'all target questions retain source page and image evidence'
);

select ok(
    not exists (
        with expected_answers (question_number, expected_answer) as (
            values
            (1, 'd')), (2, 'b'), (4, 'e'), (6, 'b'), (7, 'd'),
            (8, 'e')), (10, 'a'), (11, 'd'), (14, 'd'), (15, 'b'),
            (16, 'b')), (17, 'c'), (18, 'a'), (19, 'c'), (20, 'a'),
            (22, 'e')), (23, 'c'), (24, 'e'), (26, 'd'), (27, 'c'),
            (28, 'b')), (29, 'a'), (31, 'a'), (33, 'd'), (34, 'e'),
            (35, 'd')), (37, 'd'), (38, 'b'), (39, 'b'), (40, 'e')
        )

        select 1
        from _pcpr_source_rows as question_row
        inner join expected_answers
            on
                question_row.source_question_number
                    = expected_answers.question_number
        where
            lower(question_row.answer)
                <> expected_answers.expected_answer
    ),
    'target answer keys match the definitive answer key'
);

select ok(
    not exists (
        select 1
        from _pcpr_source_rows
    )
    or (
        select count(*) = 30
        from _pcpr_source_rows
        where source_question_number in (
            1, 2, 4, 6, 7, 8, 10, 11, 14, 15,
            16, 17, 18, 19, 20, 22, 23, 24, 26, 27,
            28, 29, 31, 33, 34, 35, 37, 38, 39, 40
        )
        and import_status = 'quarantined'
        and reviewed_by is null
    ),
    'all linked imports remain quarantined without a fabricated reviewer'
);

select ok(
    not exists (
        select 1
        from _pcpr_source_rows
    )
    or (
        select count(*) = 100
        from _pcpr_source_rows
        where
            published = false
            and review_status = 'manual_review'
    ),
    'all 100 PCPR Tipo 1 questions remain in manual review'
);

select ok(
    not exists (
        select 1
        from _pcpr_source_rows
        where
            source_question_number = 1
            and (
            explanation not like '%funciona e apresenta sinais%'
            or explanation not like '%Em seguida, a lista de dicas%'
        )
    ),
    'rendered explanation fragments preserve word boundaries and spaces'
);

select finish();
rollback;

-- Quarantine must preserve the question, answer, and stable source identity.
begin;

select plan(6);

insert into auth.users (
    id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at
)
values (
    '33333333-3333-3333-3333-333333333333',
    'authenticated',
    'authenticated',
    'spacing-quarantine-fixture@example.test',
    '',
    now(),
    '{}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
);

insert into public.study_exam_ingestion_runs (
    id,
    mode,
    status
)
values (
    '44444444-4444-4444-4444-444444444444',
    'publish',
    'running'
);

insert into public.study_questions (
    exam_name,
    exam_year,
    board,
    discipline,
    topic,
    difficulty,
    prompt,
    options,
    source_url,
    rights_holder,
    license_status,
    source_license,
    source_attribution,
    rights_basis,
    source_document_sha256,
    source_page,
    source_question_number,
    source_fingerprint,
    origin,
    review_status,
    reviewed_at,
    published,
    created_by
)
values (
    'ER spacing quarantine fixture',
    2026,
    'FGV',
    'Língua Portuguesa',
    'Espaçamento',
    'Fácil',
    'Enunciado de teste com palavras separadas corretamente.',
    '[{"id":"a","text":"Primeira alternativa de teste."},'
    '{"id":"b","text":"Segunda alternativa de teste."}]'::jsonb,
    'https://conhecimento.fgv.br/fixture',
    'FGV',
    'official_publication',
    'official_publication',
    'FGV — fixture de teste',
    'official_publication',
    repeat('a', 64),
    2,
    11,
    repeat('b', 64),
    'exam_import',
    'admin_approved',
    now(),
    true,
    '33333333-3333-3333-3333-333333333333'
);

insert into public.study_question_answers (
    question_id,
    answer,
    explanation
)
values (
    (
        select id
        from public.study_questions
        where
            source_document_sha256 = repeat('a', 64)
            and source_page = 2
            and source_question_number = 11
    ),
    'a',
    'Gabarito de fixture que deve ser preservado.'
);

insert into public.study_exam_question_imports (
    board,
    exam_name,
    exam_year,
    discipline,
    topic,
    difficulty,
    question_format,
    role_name,
    source_url,
    exam_pdf_url,
    source_document_sha256,
    source_page,
    source_question_number,
    prompt,
    options,
    suggested_answer,
    fingerprint,
    rights_basis,
    official_release_verified,
    rights_review_status,
    status,
    created_by,
    reviewed_by,
    reviewed_at,
    published_question_id,
    auto_validation_score,
    auto_validation_evidence,
    auto_reviewed_at
)
values (
    'FGV',
    'ER spacing quarantine fixture',
    2026,
    'Língua Portuguesa',
    'Espaçamento',
    'Fácil',
    'multiple_choice',
    '',
    'https://conhecimento.fgv.br/fixture',
    'https://conhecimento.fgv.br/fixture/prova.pdf',
    repeat('a', 64),
    2,
    11,
    'Enunciado de teste com palavras separadas corretamente.',
    '[{"id":"a","text":"Primeira alternativa de teste."},'
    '{"id":"b","text":"Segunda alternativa de teste."}]'::jsonb,
    'a',
    repeat('b', 64),
    'official_publication',
    true,
    'accepted',
    'published',
    '33333333-3333-3333-3333-333333333333',
    '33333333-3333-3333-3333-333333333333',
    now(),
    (
        select id
        from public.study_questions
        where
            source_document_sha256 = repeat('a', 64)
            and source_page = 2
            and source_question_number = 11
    ),
    100,
    '{"checks":{"textSpacingValid":true}}'::jsonb,
    now()
);

set local role service_role;
select set_config(
    'request.jwt.claims',
    '{"role":"service_role"}',
    true
) as jwt_claims;

select is(
    public.quarantine_study_exam_question_import_automated(
        repeat('a', 64),
        2,
        11,
        'Espaçamento suspeito de fixture.',
        '44444444-4444-4444-4444-444444444444'
    ),
    (
        select id
        from public.study_questions
        where
            source_document_sha256 = repeat('a', 64)
            and source_page = 2
            and source_question_number = 11
    ),
    'returns the stable ID of the quarantined question'
);

select is(
    (
        select published
        from public.study_questions
        where
            source_document_sha256 = repeat('a', 64)
            and source_page = 2
            and source_question_number = 11
    ),
    false,
    'removes the question from the public catalog'
);

select is(
    (
        select review_status
        from public.study_questions
        where
            source_document_sha256 = repeat('a', 64)
            and source_page = 2
            and source_question_number = 11
    ),
    'manual_review',
    'marks the question for manual review'
);

select is(
    (
        select status
        from public.study_exam_question_imports
        where
            source_document_sha256 = repeat('a', 64)
            and source_page = 2
            and source_question_number = 11
    ),
    'quarantined',
    'marks the import queue record as quarantined'
);

select is(
    (
        select published_question_id
        from public.study_exam_question_imports
        where
            source_document_sha256 = repeat('a', 64)
            and source_page = 2
            and source_question_number = 11
    ),
    (
        select id
        from public.study_questions
        where
            source_document_sha256 = repeat('a', 64)
            and source_page = 2
            and source_question_number = 11
    ),
    'preserves the stable question ID for corrective reimport'
);

select is(
    (
        select count(*)
        from public.study_question_answers as answers
        inner join public.study_questions as questions
            on answers.question_id = questions.id
        where
            questions.source_document_sha256 = repeat('a', 64)
            and questions.source_page = 2
            and questions.source_question_number = 11
    ),
    1::bigint,
    'preserves the answer key and associated history'
);

reset role;
select finish();
rollback;

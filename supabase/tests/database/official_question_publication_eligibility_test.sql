-- Official-publication questions require explicit admin approval for access.
begin;

select plan(8);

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
values
(
    '55555555-5555-4555-8555-555555555555',
    'authenticated',
    'authenticated',
    'official-access-fixture@example.test',
    '',
    now(),
    '{}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
);

insert into public.study_questions (
    discipline,
    topic,
    difficulty,
    board,
    exam_name,
    exam_year,
    prompt,
    options,
    explanation,
    source_url,
    rights_holder,
    license_status,
    license_proof_url,
    published,
    origin,
    review_status,
    rights_basis,
    source_document_sha256,
    source_page,
    source_question_number,
    source_fingerprint
)
values
(
    'Direito',
    'Publicação oficial',
    'Fácil',
    'Fixture',
    'ER OFFICIAL ACCESS approved',
    2026,
    'Enunciado literal da questão oficial aprovada.',
    '[{"id":"a","text":"Alternativa A"},'
    '{"id":"b","text":"Alternativa B"}]'::jsonb,
    'Explicação conferida.',
    'https://example.com/official.pdf',
    'Banca oficial',
    'official_publication',
    null,
    true,
    'exam_import',
    'admin_approved',
    'official_publication',
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    1,
    1,
    'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789'
),
(
    'Direito',
    'Publicação oficial',
    'Fácil',
    'Fixture',
    'ER OFFICIAL ACCESS auto',
    2026,
    'Enunciado literal ainda sem aprovação humana.',
    '[{"id":"a","text":"Alternativa A"},'
    '{"id":"b","text":"Alternativa B"}]'::jsonb,
    'Explicação pendente.',
    'https://example.com/official.pdf',
    'Banca oficial',
    'official_publication',
    null,
    false,
    'exam_import',
    'manual_review',
    'official_publication',
    '1123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    1,
    2,
    'bbcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789'
);

insert into public.study_question_answers (
    question_id,
    answer,
    explanation
)
select
    id as question_id,
    'a' as answer,
    'Explicação conferida.' as explanation
from public.study_questions
where exam_name = 'ER OFFICIAL ACCESS approved';

insert into public.study_question_answers (
    question_id,
    answer,
    explanation
)
select
    id as question_id,
    'a' as answer,
    'Explicação pendente.' as explanation
from public.study_questions
where exam_name = 'ER OFFICIAL ACCESS auto';

create temporary table official_access_fixture (
    fixture_name text primary key,
    question_id bigint not null
) on commit drop;

insert into official_access_fixture (fixture_name, question_id)
select
    exam_name,
    id
from public.study_questions
where exam_name in (
    'ER OFFICIAL ACCESS approved',
    'ER OFFICIAL ACCESS auto'
);

grant select on official_access_fixture to authenticated;

set local role anon;
select is(
    (
        select count(*)
        from public.study_questions
        where exam_name = 'ER OFFICIAL ACCESS approved'
    ),
    1::bigint,
    'anon can read an admin-approved official question'
);
select is(
    (
        select count(*)
        from public.study_questions
        where exam_name = 'ER OFFICIAL ACCESS auto'
    ),
    0::bigint,
    'anon cannot read an unapproved official question'
);
reset role;

set local role authenticated;
select set_config(
    'request.jwt.claims',
    json_build_object(
        'sub', '55555555-5555-4555-8555-555555555555',
        'role', 'authenticated',
        'app_metadata', json_build_object()
    )::text,
    true
) as jwt_claims;
select set_config(
    'request.jwt.claim.sub',
    '55555555-5555-4555-8555-555555555555',
    true
) as jwt_subject;

select is(
    (
        select count(*)
        from public.study_questions
        where exam_name = 'ER OFFICIAL ACCESS approved'
    ),
    1::bigint,
    'authenticated students can read an admin-approved official question'
);
select is(
    (
        select count(*)
        from public.study_questions
        where exam_name = 'ER OFFICIAL ACCESS auto'
    ),
    0::bigint,
    'authenticated students cannot read an unapproved official question'
);
reset role;

select throws_ok(
    format(
        'update public.study_questions set published = true where id = %s',
        (
            select question_id
            from official_access_fixture
            where fixture_name = 'ER OFFICIAL ACCESS auto'
        )
    ),
    '23514',
    'new row for relation "study_questions" violates check constraint '
    '"study_questions_official_approval_check"',
    'database blocks automatic official publication'
);

set local role authenticated;
select set_config(
    'request.jwt.claims',
    json_build_object(
        'sub', '55555555-5555-4555-8555-555555555555',
        'role', 'authenticated',
        'app_metadata', json_build_object()
    )::text,
    true
) as jwt_claims;
select set_config(
    'request.jwt.claim.sub',
    '55555555-5555-4555-8555-555555555555',
    true
) as jwt_subject;

select throws_ok(
    format(
        'select public.begin_study_question_answer_attempts('
        'array[%s]::bigint[])',
        (
            select question_id
            from official_access_fixture
            where fixture_name = 'ER OFFICIAL ACCESS auto'
        )
    ),
    '22023',
    'Uma ou mais questões não estão publicadas, licenciadas '
    'ou possuem gabarito indisponível.',
    'answer-attempt RPC rejects an unapproved official question'
);

create temporary table approved_attempt (
    question_id bigint,
    attempt_id uuid
) on commit drop;
grant select, insert on approved_attempt to authenticated;

insert into approved_attempt
select
    (item ->> 'question_id')::bigint,
    (item ->> 'attempt_id')::uuid
from pg_catalog.jsonb_array_elements(
    public.begin_study_question_answer_attempts(
        array[
            (
                select question_id
                from official_access_fixture
                where fixture_name = 'ER OFFICIAL ACCESS approved'
            )
        ]
    ) -> 'attempts'
) as item;

select is(
    (select count(*) from approved_attempt),
    1::bigint,
    'RPC issues a token for an admin-approved official question'
);

select is(
    public.check_study_question_answer(
        (select question_id from approved_attempt),
        'a',
        (select attempt_id from approved_attempt)
    ) ->> 'correct',
    'true',
    'RPC corrects an admin-approved official question'
);

reset role;
select finish();
rollback;

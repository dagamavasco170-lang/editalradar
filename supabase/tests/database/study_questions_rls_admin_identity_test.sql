-- Admin creator identity and answer CRUD checks for RLS.
-- Disposable local Supabase only; fixtures are rolled back.

begin;

select plan(12);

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
        '22222222-2222-2222-2222-222222222222',
        'authenticated',
        'authenticated',
        'rls-admin-fixture@example.test',
        '',
        now(),
        '{"role":"admin"}'::jsonb,
        '{}'::jsonb,
        now(),
        now()
    ),
    (
        '11111111-1111-1111-1111-111111111111',
        'authenticated',
        'authenticated',
        'rls-user-fixture@example.test',
        '',
        now(),
        '{}'::jsonb,
        '{}'::jsonb,
        now(),
        now()
    );

set role authenticated;

select set_config(
    'request.jwt.claims',
    '{"sub":"22222222-2222-2222-2222-222222222222",'
        || '"role":"authenticated",'
        || '"app_metadata":{"role":"admin"}}',
    true
) as claims_configured;

select set_config(
    'request.jwt.claim.sub',
    '22222222-2222-2222-2222-222222222222',
    true
) as subject_configured;

select is(
    auth.uid(),
    '22222222-2222-2222-2222-222222222222'::uuid,
    'admin auth.uid resolves to the authenticated fixture'
);

select is(
    auth.jwt() -> 'app_metadata' ->> 'role',
    'admin',
    'admin authorization comes from app_metadata'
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
    published,
    origin,
    review_status,
    created_by
)
values (
    'Segurança',
    'Mutation RLS admin',
    'Fácil',
    'Fixture',
    'ER RLS ADMIN IDENTITY',
    2026,
    'Admin-created fixture prompt',
    '["A","B"]'::jsonb,
    'Fixture explanation',
    'https://example.com/fixture',
    'Fixture',
    'public_domain',
    false,
    'manual',
    'not_required',
    '22222222-2222-2222-2222-222222222222'::uuid
);

select is(
    (
        select count(*) as row_count
        from public.study_questions
        where exam_name = 'ER RLS ADMIN IDENTITY'
    ),
    1::bigint,
    'admin INSERT succeeds when created_by matches auth.uid'
);

select is(
    (
        select created_by as creator_id
        from public.study_questions
        where exam_name = 'ER RLS ADMIN IDENTITY'
    ),
    '22222222-2222-2222-2222-222222222222'::uuid,
    'stored creator identity equals the authenticated admin'
);

select throws_ok(
    $rls$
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
            published,
            origin,
            review_status,
            created_by
        )
        values (
            'Segurança',
            'Mutation RLS admin',
            'Fácil',
            'Fixture',
            'ER RLS ADMIN SPOOF INSERT',
            2026,
            'Spoofed creator fixture',
            '["A","B"]'::jsonb,
            'Fixture explanation',
            'https://example.com/fixture',
            'Fixture',
            'public_domain',
            false,
            'manual',
            'not_required',
            '11111111-1111-1111-1111-111111111111'::uuid
        )
    $rls$,
    '42501',
    'new row violates row-level security policy for table "study_questions"',
    'admin cannot insert a question for another creator'
);

update public.study_questions
set prompt = 'Admin-updated fixture prompt'
where exam_name = 'ER RLS ADMIN IDENTITY';

select is(
    (
        select count(*) as row_count
        from public.study_questions
        where exam_name = 'ER RLS ADMIN IDENTITY'
            and prompt = 'Admin-updated fixture prompt'
    ),
    1::bigint,
    'admin UPDATE succeeds for the owned question'
);

select throws_ok(
    $rls$
        update public.study_questions
        set created_by = '11111111-1111-1111-1111-111111111111'::uuid
        where exam_name = 'ER RLS ADMIN IDENTITY'
    $rls$,
    '42501',
    'new row violates row-level security policy for table "study_questions"',
    'admin cannot reassign created_by to another account'
);

select is(
    (
        select created_by as creator_id
        from public.study_questions
        where exam_name = 'ER RLS ADMIN IDENTITY'
    ),
    '22222222-2222-2222-2222-222222222222'::uuid,
    'rejected creator reassignment leaves created_by unchanged'
);

insert into public.study_question_answers (
    question_id,
    answer,
    explanation,
    created_by
)
select
    question.id as question_id,
    'A' as answer,
    'Admin-created answer fixture' as explanation,
    '22222222-2222-2222-2222-222222222222'::uuid as created_by
from public.study_questions as question
where question.exam_name = 'ER RLS ADMIN IDENTITY';

select is(
    (
        select count(*) as row_count
        from public.study_question_answers as answer
        join public.study_questions as question
            on question.id = answer.question_id
        where question.exam_name = 'ER RLS ADMIN IDENTITY'
    ),
    1::bigint,
    'admin INSERT succeeds for the linked answer'
);

update public.study_question_answers
set explanation = 'Admin-updated answer fixture'
where question_id = (
    select question.id
    from public.study_questions as question
    where question.exam_name = 'ER RLS ADMIN IDENTITY'
);

select is(
    (
        select count(*) as row_count
        from public.study_question_answers as answer
        join public.study_questions as question
            on question.id = answer.question_id
        where question.exam_name = 'ER RLS ADMIN IDENTITY'
            and answer.explanation = 'Admin-updated answer fixture'
    ),
    1::bigint,
    'admin UPDATE succeeds for the linked answer'
);

delete from public.study_question_answers
where question_id = (
    select question.id
    from public.study_questions as question
    where question.exam_name = 'ER RLS ADMIN IDENTITY'
);

select is(
    (
        select count(*) as row_count
        from public.study_question_answers as answer
        join public.study_questions as question
            on question.id = answer.question_id
        where question.exam_name = 'ER RLS ADMIN IDENTITY'
    ),
    0::bigint,
    'admin DELETE succeeds for the linked answer'
);

delete from public.study_questions
where exam_name = 'ER RLS ADMIN IDENTITY';

select is(
    (
        select count(*) as row_count
        from public.study_questions
        where exam_name = 'ER RLS ADMIN IDENTITY'
    ),
    0::bigint,
    'admin DELETE removes the exact question fixture'
);

reset role;

select * from finish();

rollback;

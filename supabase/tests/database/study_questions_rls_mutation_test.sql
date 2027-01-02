-- Question and answer mutation authorization under RLS.
-- Fixtures use local Supabase only and are rolled back at the end.

begin;

select plan(20);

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
        '{}'::jsonb,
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
    review_status
)
values (
    'Segurança',
    'Mutation RLS',
    'Fácil',
    'Fixture',
    'ER RLS MUTATION FIXTURE',
    2026,
    'Prompt used only by transactional RLS tests',
    '["A","B"]'::jsonb,
    'Fixture explanation',
    'https://example.com/fixture',
    'Fixture',
    'public_domain',
    null,
    false,
    'manual',
    'not_required'
);

insert into public.study_question_answers (
    question_id,
    answer,
    explanation
)
select
    question.id as question_id,
    'A' as answer,
    'Fixture answer' as explanation
from public.study_questions as question
where question.exam_name = 'ER RLS MUTATION FIXTURE';

set role authenticated;

select set_config(
    'request.jwt.claims',
    '{"sub":"11111111-1111-1111-1111-111111111111",'
        || '"role":"authenticated","app_metadata":{}}',
    true
) as claims_configured;

select set_config(
    'request.jwt.claim.sub',
    '11111111-1111-1111-1111-111111111111',
    true
) as subject_configured;

select is(
    (
        select count(*) as row_count
        from public.study_questions
        where exam_name = 'ER RLS MUTATION FIXTURE'
    ),
    0::bigint,
    'non-admin cannot read an unpublished fixture'
);

update public.study_questions
set prompt = 'Unauthorized mutation'
where exam_name = 'ER RLS MUTATION FIXTURE';

reset role;

select is(
    (
        select question.prompt as prompt
        from public.study_questions as question
        where question.exam_name = 'ER RLS MUTATION FIXTURE'
    ),
    'Prompt used only by transactional RLS tests',
    'non-admin UPDATE is blocked by RLS'
);

set role authenticated;

select set_config(
    'request.jwt.claims',
    '{"sub":"11111111-1111-1111-1111-111111111111",'
        || '"role":"authenticated","app_metadata":{}}',
    true
) as claims_configured;

select set_config(
    'request.jwt.claim.sub',
    '11111111-1111-1111-1111-111111111111',
    true
) as subject_configured;

delete from public.study_questions
where exam_name = 'ER RLS MUTATION FIXTURE';

reset role;

select is(
    (
        select count(*) as row_count
        from public.study_questions
        where exam_name = 'ER RLS MUTATION FIXTURE'
    ),
    1::bigint,
    'non-admin DELETE is blocked by RLS'
);

set role authenticated;

select set_config(
    'request.jwt.claims',
    '{"sub":"11111111-1111-1111-1111-111111111111",'
        || '"role":"authenticated","app_metadata":{}}',
    true
) as claims_configured;

select set_config(
    'request.jwt.claim.sub',
    '11111111-1111-1111-1111-111111111111',
    true
) as subject_configured;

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
            'Mutation RLS',
            'Fácil',
            'Fixture',
            'ER RLS MUTATION UNAUTHORIZED INSERT',
            2026,
            'Prompt for unauthorized insert',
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
    'non-admin INSERT is rejected by policy'
);

delete from public.study_question_answers
where question_id = (
    select question.id
    from public.study_questions as question
    where question.exam_name = 'ER RLS MUTATION FIXTURE'
);

reset role;

select is(
    (
        select count(*) as row_count
        from public.study_question_answers as answer
        join public.study_questions as question
            on question.id = answer.question_id
        where question.exam_name = 'ER RLS MUTATION FIXTURE'
    ),
    1::bigint,
    'non-admin cannot DELETE an answer row'
);

set role authenticated;

select set_config(
    'request.jwt.claims',
    '{"sub":"22222222-2222-2222-2222-222222222222",'
        || '"role":"authenticated","app_metadata":{"role":"admin"}}',
    true
) as claims_configured;

select set_config(
    'request.jwt.claim.sub',
    '22222222-2222-2222-2222-222222222222',
    true
) as subject_configured;

select is(
    (
        select count(*) as row_count
        from public.study_questions
        where exam_name = 'ER RLS MUTATION FIXTURE'
    ),
    1::bigint,
    'admin can read an unpublished fixture'
);

select is(
    auth.uid(),
    '22222222-2222-2222-2222-222222222222'::uuid,
    'admin auth.uid resolves to the admin fixture'
);

select is(
    auth.jwt() -> 'app_metadata' ->> 'role',
    'admin',
    'admin role comes from app_metadata'
);

delete from public.study_questions
where exam_name = 'ER RLS MUTATION FIXTURE';

select is(
    (
        select count(*) as row_count
        from public.study_questions
        where exam_name = 'ER RLS MUTATION FIXTURE'
    ),
    0::bigint,
    'admin DELETE removes the exact original fixture'
);

select is(
    (
        select count(*) as row_count
        from public.study_question_answers as answer
        join public.study_questions as question
            on question.id = answer.question_id
        where question.exam_name = 'ER RLS MUTATION FIXTURE'
    ),
    0::bigint,
    'admin DELETE cascades to the original answer fixture'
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
    created_by
)
values (
    'Segurança',
    'Mutation RLS admin',
    'Fácil',
    'Fixture',
    'ER RLS MUTATION ADMIN CRUD',
    2026,
    'Admin-created fixture prompt',
    '["A","B"]'::jsonb,
    'Fixture explanation',
    'https://example.com/fixture',
    'Fixture',
    'public_domain',
    null,
    false,
    'manual',
    'not_required',
    '22222222-2222-2222-2222-222222222222'::uuid
);

select is(
    (
        select count(*) as row_count
        from public.study_questions
        where exam_name = 'ER RLS MUTATION ADMIN CRUD'
    ),
    1::bigint,
    'admin INSERT succeeds with matching auth.uid'
);

select is(
    (
        select question.created_by as creator_id
        from public.study_questions as question
        where question.exam_name = 'ER RLS MUTATION ADMIN CRUD'
    ),
    '22222222-2222-2222-2222-222222222222'::uuid,
    'admin-created question stores auth.uid as created_by'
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
            'ER RLS MUTATION ADMIN SPOOF INSERT',
            2026,
            'Admin spoofed creator fixture',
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
    'admin cannot INSERT a question for another creator'
);

update public.study_questions
set prompt = 'Admin-updated fixture prompt'
where exam_name = 'ER RLS MUTATION ADMIN CRUD';

select is(
    (
        select count(*) as row_count
        from public.study_questions
        where exam_name = 'ER RLS MUTATION ADMIN CRUD'
            and prompt = 'Admin-updated fixture prompt'
    ),
    1::bigint,
    'admin UPDATE succeeds on the owned question'
);

select throws_ok(
    $rls$
        update public.study_questions
        set created_by = '11111111-1111-1111-1111-111111111111'::uuid
        where exam_name = 'ER RLS MUTATION ADMIN CRUD'
    $rls$,
    '42501',
    'new row violates row-level security policy for table "study_questions"',
    'admin cannot reassign created_by away from auth.uid'
);

select is(
    (
        select question.created_by as creator_id
        from public.study_questions as question
        where question.exam_name = 'ER RLS MUTATION ADMIN CRUD'
    ),
    '22222222-2222-2222-2222-222222222222'::uuid,
    'rejected created_by update leaves the original creator unchanged'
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
where question.exam_name = 'ER RLS MUTATION ADMIN CRUD';

select is(
    (
        select count(*) as row_count
        from public.study_question_answers as answer
        join public.study_questions as question
            on question.id = answer.question_id
        where question.exam_name = 'ER RLS MUTATION ADMIN CRUD'
    ),
    1::bigint,
    'admin INSERT succeeds for the linked answer'
);

update public.study_question_answers
set explanation = 'Admin-updated answer fixture'
where question_id = (
    select question.id
    from public.study_questions as question
    where question.exam_name = 'ER RLS MUTATION ADMIN CRUD'
);

select is(
    (
        select count(*) as row_count
        from public.study_question_answers as answer
        join public.study_questions as question
            on question.id = answer.question_id
        where question.exam_name = 'ER RLS MUTATION ADMIN CRUD'
            and answer.explanation = 'Admin-updated answer fixture'
    ),
    1::bigint,
    'admin UPDATE succeeds for the linked answer'
);

delete from public.study_question_answers
where question_id = (
    select question.id
    from public.study_questions as question
    where question.exam_name = 'ER RLS MUTATION ADMIN CRUD'
);

select is(
    (
        select count(*) as row_count
        from public.study_question_answers as answer
        join public.study_questions as question
            on question.id = answer.question_id
        where question.exam_name = 'ER RLS MUTATION ADMIN CRUD'
    ),
    0::bigint,
    'admin DELETE succeeds for the linked answer'
);

delete from public.study_questions
where exam_name = 'ER RLS MUTATION ADMIN CRUD';

select is(
    (
        select count(*) as row_count
        from public.study_questions
        where exam_name = 'ER RLS MUTATION ADMIN CRUD'
    ),
    0::bigint,
    'admin DELETE succeeds on the exact admin-created fixture'
);

reset role;

select * from finish();

rollback;

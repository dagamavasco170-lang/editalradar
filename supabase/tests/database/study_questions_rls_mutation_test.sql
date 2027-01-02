-- Mutation/authorization behavior for question and answer RLS.
-- Runs only in the local Supabase test database; all fixture changes roll back.
begin;

select plan(23);

-- Fixture admin identity satisfies the auth.users FK; transaction rollback removes it.
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('22222222-2222-2222-2222-222222222222', 'authenticated', 'authenticated', 'rls-admin-fixture@example.test', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('11111111-1111-1111-1111-111111111111', 'authenticated', 'authenticated', 'rls-user-fixture@example.test', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now());

insert into public.study_questions
  (discipline,topic,difficulty,board,exam_name,exam_year,prompt,options,explanation,source_url,rights_holder,license_status,license_proof_url,published,origin,review_status)
values
  ('Segurança','Mutation RLS','Fácil','Fixture','ER RLS MUTATION fixture',2026,
   'Prompt used only by transactional RLS tests','["A","B"]'::jsonb,'Fixture explanation',
   'https://example.com/fixture','Fixture','public_domain',null,false,'manual','not_required');

insert into public.study_question_answers (question_id,answer,explanation)
select id,'A','Fixture answer' from public.study_questions
where exam_name='ER RLS MUTATION fixture';

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","app_metadata":{}}';

select is(
  (select count(*) from public.study_questions where exam_name='ER RLS MUTATION fixture'),
  0::bigint,
  'non-admin cannot read unpublished fixture'
);

update public.study_questions set prompt='Unauthorized mutation'
where exam_name='ER RLS MUTATION fixture';
reset role;
select is(
  (select prompt from public.study_questions where exam_name='ER RLS MUTATION fixture'),
  'Prompt used only by transactional RLS tests',
  'non-admin UPDATE is blocked by RLS'
);
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","app_metadata":{}}';

delete from public.study_questions where exam_name='ER RLS MUTATION fixture';
reset role;
select is(
  (select count(*) from public.study_questions where exam_name='ER RLS MUTATION fixture'),
  1::bigint,
  'non-admin DELETE is blocked by RLS'
);
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","app_metadata":{}}';

select throws_ok(
  $$insert into public.study_questions
    (discipline,topic,difficulty,board,exam_name,exam_year,prompt,options,explanation,source_url,rights_holder,license_status,published,origin,review_status,created_by)
    values ('Segurança','Mutation RLS','Fácil','Fixture','ER RLS MUTATION unauthorized insert',2026,
    'Prompt for unauthorized insert','["A","B"]'::jsonb,'Fixture explanation',
    'https://example.com/fixture','Fixture','public_domain',false,'manual','not_required',
    '11111111-1111-1111-1111-111111111111')$$,
  '42501',
  'new row violates row-level security policy for table "study_questions"',
  'non-admin INSERT is rejected by policy'
);

delete from public.study_question_answers
where question_id in (select id from public.study_questions where exam_name='ER RLS MUTATION fixture');
reset role;
select is(
  (select count(*) from public.study_question_answers a join public.study_questions q on q.id=a.question_id where q.exam_name='ER RLS MUTATION fixture'),
  1::bigint,
  'non-admin cannot DELETE answer row'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","app_metadata":{"role":"admin"}}';
set local request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';

select is(
  (select auth.uid()),
  '22222222-2222-2222-2222-222222222222'::uuid,
  'admin fixture auth.uid resolves to the fixture user'
);
select ok(
  (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin',
  'admin fixture JWT app_metadata role resolves to admin'
);
select ok(
  (select auth.uid()) = '22222222-2222-2222-2222-222222222222'::uuid,
  'admin INSERT created_by predicate matches auth.uid'
);
select ok(
  (coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin')
  and ('22222222-2222-2222-2222-222222222222'::uuid = (select auth.uid())),
  'admin INSERT RLS check expression evaluates true'
);

select is(
  (select count(*) from public.study_questions where exam_name='ER RLS MUTATION fixture'),
  1::bigint,
  'admin can read unpublished fixture'
);
delete from public.study_questions where exam_name='ER RLS MUTATION fixture';
select is(
  (select count(*) from public.study_questions where exam_name='ER RLS MUTATION fixture'),
  0::bigint,
  'admin can delete fixture question'
);
select is(
  (select count(*) from public.study_question_answers a join public.study_questions q on q.id=a.question_id where q.exam_name='ER RLS MUTATION fixture'),
  0::bigint,
  'admin delete cascades fixture answer row'
);

-- Admin insert/update/delete path. created_by matches the admin fixture user.
insert into public.study_questions
  (discipline,topic,difficulty,board,exam_name,exam_year,prompt,options,explanation,source_url,rights_holder,license_status,license_proof_url,published,origin,review_status,created_by)
values
  ('Segurança','Mutation RLS admin','Fácil','Fixture','ER RLS MUTATION admin CRUD',2026,
   'Admin-created fixture prompt','["A","B"]'::jsonb,'Fixture explanation',
   'https://example.com/fixture','Fixture','public_domain',null,false,'manual','not_required','22222222-2222-2222-2222-222222222222');
select is(
  (select count(*) from public.study_questions where exam_name='ER RLS MUTATION admin CRUD'),
  1::bigint,
  'admin INSERT succeeds with matching auth user fixture'
);
select is(
  (select created_by from public.study_questions where exam_name='ER RLS MUTATION admin CRUD'),
  '22222222-2222-2222-2222-222222222222'::uuid,
  'admin-created question persists created_by equal to auth.uid'
);
select throws_ok(
  $rls$insert into public.study_questions
    (discipline,topic,difficulty,board,exam_name,exam_year,prompt,options,explanation,source_url,rights_holder,license_status,published,origin,review_status,created_by)
    values ('Segurança','Mutation RLS admin','Fácil','Fixture','ER RLS MUTATION admin spoof insert',2026,
    'Admin spoofed creator fixture','["A","B"]'::jsonb,'Fixture explanation',
    'https://example.com/fixture','Fixture','public_domain',false,'manual','not_required',
    '11111111-1111-1111-1111-111111111111')$rls$,
  '42501',
  'new row violates row-level security policy for table "study_questions"',
  'admin cannot INSERT a question with another user as created_by'
);
update public.study_questions set prompt='Admin-updated fixture prompt'
where exam_name='ER RLS MUTATION admin CRUD';
select is(
  (select count(*) from public.study_questions where exam_name='ER RLS MUTATION admin CRUD' and prompt='Admin-updated fixture prompt'),
  1::bigint,
  'admin UPDATE succeeds on fixture'
);
select throws_ok(
  $rls$update public.study_questions
       set created_by = '11111111-1111-1111-1111-111111111111'::uuid
     where exam_name = 'ER RLS MUTATION admin CRUD'$rls$,
  '42501',
  'new row violates row-level security policy for table "study_questions"',
  'admin cannot reassign created_by away from auth.uid'
);
select is(
  (select created_by from public.study_questions where exam_name='ER RLS MUTATION admin CRUD'),
  '22222222-2222-2222-2222-222222222222'::uuid,
  'rejected created_by update leaves the original creator unchanged'
);
insert into public.study_question_answers
  (question_id, answer, explanation, created_by)
select id, 'A', 'Admin-created answer fixture', '22222222-2222-2222-2222-222222222222'::uuid
from public.study_questions
where exam_name = 'ER RLS MUTATION admin CRUD';
select is(
  (select count(*)
     from public.study_question_answers answer
     join public.study_questions question on question.id = answer.question_id
    where question.exam_name = 'ER RLS MUTATION admin CRUD'),
  1::bigint,
  'admin INSERT succeeds for the linked answer row'
);
update public.study_question_answers
   set explanation = 'Admin-updated answer fixture'
 where question_id = (
   select id from public.study_questions where exam_name = 'ER RLS MUTATION admin CRUD'
 );
select is(
  (select count(*)
     from public.study_question_answers answer
     join public.study_questions question on question.id = answer.question_id
    where question.exam_name = 'ER RLS MUTATION admin CRUD'
      and answer.explanation = 'Admin-updated answer fixture'),
  1::bigint,
  'admin UPDATE succeeds for the linked answer row'
);
delete from public.study_question_answers
where question_id = (
  select id from public.study_questions where exam_name = 'ER RLS MUTATION admin CRUD'
);
select is(
  (select count(*)
     from public.study_question_answers answer
     join public.study_questions question on question.id = answer.question_id
    where question.exam_name = 'ER RLS MUTATION admin CRUD'),
  0::bigint,
  'admin DELETE succeeds for the linked answer row'
);
delete from public.study_questions where exam_name='ER RLS MUTATION admin CRUD';
select is(
  (select count(*) from public.study_questions where exam_name='ER RLS MUTATION admin CRUD'),
  0::bigint,
  'admin DELETE succeeds on the exact admin-created fixture'
);

reset role;
select is(
  (select count(*) from public.study_questions where exam_name='ER RLS MUTATION fixture'),
  0::bigint,
  'fixture cleanup confirmed before transaction rollback'
);

select * from finish();
rollback;

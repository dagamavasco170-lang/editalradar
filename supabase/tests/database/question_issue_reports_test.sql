-- RLS and workflow contract for learner-submitted question issue reports.
begin;
select plan(11);

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values
 ('22222222-2222-2222-2222-222222222222','authenticated','authenticated','issue-admin@example.test','',now(),'{}'::jsonb,'{}'::jsonb,now(),now()),
 ('33333333-3333-3333-3333-333333333333','authenticated','authenticated','issue-user@example.test','',now(),'{}'::jsonb,'{}'::jsonb,now(),now());

insert into public.study_questions
 (discipline,topic,difficulty,board,exam_name,exam_year,prompt,options,explanation,source_url,rights_holder,license_status,published,created_by)
values
 ('Direito Administrativo','Atos administrativos','Fácil','Fixture','ER issue report fixture',2026,
  'Enunciado de teste para sinalização de qualidade.','["A","B"]'::jsonb,'Explicação de teste.',
  'https://example.com/issue-report','Fixture','public_domain',true,'22222222-2222-2222-2222-222222222222');

insert into public.study_questions
 (discipline,topic,difficulty,board,exam_name,exam_year,prompt,options,explanation,source_url,rights_holder,license_status,published,created_by)
values
 ('Direito Administrativo','Atos administrativos','Fácil','Fixture','ER unpublished issue report fixture',2026,
  'Enunciado privado de teste para sinalização.','["A","B"]'::jsonb,'Explicação de teste.',
  'https://example.com/issue-report-private','Fixture','public_domain',false,'22222222-2222-2222-2222-222222222222');

create temporary table issue_report_fixture_ids (exam_name text primary key, question_id bigint);
insert into issue_report_fixture_ids
select exam_name,id from public.study_questions where exam_name in ('ER issue report fixture','ER unpublished issue report fixture');
grant select on issue_report_fixture_ids to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","app_metadata":{}}';
set local request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';

insert into public.study_question_issue_reports(question_id,reported_by,issue_type,description)
select id,'33333333-3333-3333-3333-333333333333','incorrect_answer','Relato de teste sobre gabarito incorreto.'
from public.study_questions where exam_name='ER issue report fixture';

select is((select count(*) from public.study_question_issue_reports),1::bigint,'reporter can insert a report for a persisted question');
select is((select count(*) from public.study_question_issue_reports where reported_by='33333333-3333-3333-3333-333333333333'),1::bigint,'reporter can read own report');

select throws_ok(
 $test$insert into public.study_question_issue_reports(question_id,reported_by,issue_type,description)
   select id,'22222222-2222-2222-2222-222222222222','other','Tentativa de falsificar o autor do relato.'
   from public.study_questions where exam_name='ER issue report fixture'$test$,
 '42501',
 'new row violates row-level security policy for table "study_question_issue_reports"',
 'reporter cannot submit a report as another user'
);
select throws_ok(
 $test$insert into public.study_question_issue_reports(question_id,reported_by,issue_type,description)
   select question_id,'33333333-3333-3333-3333-333333333333','other','Relato sobre questão não publicada.'
   from issue_report_fixture_ids where exam_name='ER unpublished issue report fixture'$test$,
 '42501',
 'new row violates row-level security policy for table "study_question_issue_reports"',
 'reporter cannot report an unpublished question'
);
select throws_ok(
 $test$insert into public.study_question_issue_reports(question_id,reported_by,issue_type,description)
   select id,'33333333-3333-3333-3333-333333333333','invalid_type','Relato com categoria inválida.'
   from public.study_questions where exam_name='ER issue report fixture'$test$,
 '23514',
 null,
 'issue category is constrained by the database'
);
select throws_ok(
 $test$insert into public.study_question_issue_reports(question_id,reported_by,issue_type,description)
   select id,'33333333-3333-3333-3333-333333333333','other','curto'
   from public.study_questions where exam_name='ER issue report fixture'$test$,
 '23514',
 null,
 'description length is constrained by the database'
);
select throws_ok(
 $test$insert into public.study_question_issue_reports(question_id,reported_by,issue_type,description)
   select id,'33333333-3333-3333-3333-333333333333','incorrect_answer','Segundo relato pendente duplicado.'
   from public.study_questions where exam_name='ER issue report fixture'$test$,
 '23505',
 null,
 'duplicate pending report by same user and category is rejected'
);

update public.study_question_issue_reports set status='resolved'
where reported_by='33333333-3333-3333-3333-333333333333';
reset role;
select is((select status from public.study_question_issue_reports limit 1),'pending','non-admin cannot resolve a report');

set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","app_metadata":{"role":"admin"}}';
set local request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';

select is((select count(*) from public.study_question_issue_reports),1::bigint,'admin can read the review queue');
update public.study_question_issue_reports
set status='resolved',reviewed_by='22222222-2222-2222-2222-222222222222',reviewed_at=now(),admin_notes='Revisado no teste.'
where status='pending';
select is((select status from public.study_question_issue_reports limit 1),'resolved','admin can resolve a pending report with reviewer metadata');
select ok((select reviewed_by='22222222-2222-2222-2222-222222222222' and reviewed_at is not null from public.study_question_issue_reports limit 1),'review metadata is retained');

reset role;
select * from finish();
rollback;

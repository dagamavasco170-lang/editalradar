-- Security contract checks for the study answer key and official exam sources.
-- Catalog-only assertions: no production data is read or modified.
begin;

select plan(63);

select ok(
  not has_schema_privilege('anon', 'pgmq', 'USAGE'),
  'anon cannot use pgmq schema'
);
select ok(
  not has_schema_privilege('authenticated', 'pgmq', 'USAGE'),
  'authenticated cannot use pgmq schema'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'pgmq.q_push_delivery_retries'::regclass),
  'push retry queue has RLS enabled'
);
select ok(
  (select relrowsecurity from pg_class where oid = 'pgmq.a_push_delivery_retries'::regclass),
  'push retry archive has RLS enabled'
);
select ok(
  not exists (
    select 1 from pg_policies
    where schemaname = 'pgmq'
      and tablename in ('q_push_delivery_retries', 'a_push_delivery_retries')
      and roles && array['anon','authenticated']::name[]
  ),
  'queue tables have no client-role policies'
);
select ok(
  not has_table_privilege('anon', 'pgmq.q_push_delivery_retries', 'SELECT')
  and not has_table_privilege('authenticated', 'pgmq.q_push_delivery_retries', 'SELECT')
  and not has_table_privilege('anon', 'pgmq.a_push_delivery_retries', 'SELECT')
  and not has_table_privilege('authenticated', 'pgmq.a_push_delivery_retries', 'SELECT'),
  'client roles cannot SELECT queue or archive directly'
);

select ok(
  not has_table_privilege('anon', 'pgmq.q_push_delivery_retries', 'INSERT')
  and not has_table_privilege('anon', 'pgmq.q_push_delivery_retries', 'UPDATE')
  and not has_table_privilege('anon', 'pgmq.q_push_delivery_retries', 'DELETE')
  and not has_table_privilege('anon', 'pgmq.q_push_delivery_retries', 'TRUNCATE')
  and not has_table_privilege('anon', 'pgmq.q_push_delivery_retries', 'REFERENCES')
  and not has_table_privilege('anon', 'pgmq.q_push_delivery_retries', 'TRIGGER')
  and not has_table_privilege('anon', 'pgmq.a_push_delivery_retries', 'INSERT')
  and not has_table_privilege('anon', 'pgmq.a_push_delivery_retries', 'UPDATE')
  and not has_table_privilege('anon', 'pgmq.a_push_delivery_retries', 'DELETE')
  and not has_table_privilege('anon', 'pgmq.a_push_delivery_retries', 'TRUNCATE')
  and not has_table_privilege('anon', 'pgmq.a_push_delivery_retries', 'REFERENCES')
  and not has_table_privilege('anon', 'pgmq.a_push_delivery_retries', 'TRIGGER'),
  'anon has no maintenance or write privileges on queue tables'
);
select ok(
  not has_table_privilege('authenticated', 'pgmq.q_push_delivery_retries', 'INSERT')
  and not has_table_privilege('authenticated', 'pgmq.q_push_delivery_retries', 'UPDATE')
  and not has_table_privilege('authenticated', 'pgmq.q_push_delivery_retries', 'DELETE')
  and not has_table_privilege('authenticated', 'pgmq.q_push_delivery_retries', 'TRUNCATE')
  and not has_table_privilege('authenticated', 'pgmq.q_push_delivery_retries', 'REFERENCES')
  and not has_table_privilege('authenticated', 'pgmq.q_push_delivery_retries', 'TRIGGER')
  and not has_table_privilege('authenticated', 'pgmq.a_push_delivery_retries', 'INSERT')
  and not has_table_privilege('authenticated', 'pgmq.a_push_delivery_retries', 'UPDATE')
  and not has_table_privilege('authenticated', 'pgmq.a_push_delivery_retries', 'DELETE')
  and not has_table_privilege('authenticated', 'pgmq.a_push_delivery_retries', 'TRUNCATE')
  and not has_table_privilege('authenticated', 'pgmq.a_push_delivery_retries', 'REFERENCES')
  and not has_table_privilege('authenticated', 'pgmq.a_push_delivery_retries', 'TRIGGER'),
  'authenticated has no maintenance or write privileges on queue tables'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.study_question_answers'::regclass),
  'study_question_answers has RLS enabled'
);
select ok(
  (select relrowsecurity from pg_class where oid = 'public.study_exam_sources'::regclass),
  'study_exam_sources has RLS enabled'
);
select ok(
  not has_function_privilege('anon', 'public.check_study_question_answer(bigint,text)', 'EXECUTE'),
  'anon cannot execute answer-check RPC'
);
select ok(
  has_function_privilege('authenticated', 'public.check_study_question_answer(bigint,text)', 'EXECUTE'),
  'authenticated can execute answer-check RPC'
);
select ok(
  not has_table_privilege('anon', 'public.study_question_answers', 'SELECT'),
  'anon has no direct SELECT privilege on answer table'
);
select ok(
  has_table_privilege('authenticated', 'public.study_question_answers', 'SELECT'),
  'authenticated has table-level SELECT privilege (RLS must restrict rows)'
);
select ok(
  exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'study_question_answers'
      and policyname = 'Admins can manage study question answers'
      and roles @> array['authenticated']::name[]
  ),
  'answer table admin policy exists for authenticated'
);
select ok(
  exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'study_exam_sources'
      and policyname = 'Read published exam sources or admin review'
      and cmd = 'SELECT'
  ),
  'public exam-source read policy exists'
);
select ok(
  exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'study_exam_sources'
      and policyname in (
        'Admins can insert official exam sources',
        'Admins can update official exam sources',
        'Admins can delete official exam sources'
      )
      and roles @> array['authenticated']::name[]
    group by schemaname, tablename
    having count(distinct policyname) = 3
  ),
  'admin management policy exists for exam sources'
);
select ok(
  not (select prosecdef from pg_proc where oid = 'public.check_study_question_answer(bigint,text)'::regprocedure),
  'legacy answer endpoint runs as SECURITY INVOKER and cannot bypass RLS'
);
select ok(
  exists (
    select 1 from pg_proc
    where oid = 'public.check_study_question_answer(bigint,text)'::regprocedure
      and (
        proconfig @> array['search_path=pg_catalog, public']::text[]
        or proconfig @> array['search_path=""']::text[]
      )
  ),
  'answer-check RPC pins search_path or disables implicit schema lookup'
);
select ok(
  not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.oid = 'public.check_study_question_answer(bigint,text)'::regprocedure
      and has_function_privilege('anon', p.oid, 'EXECUTE')
  ),
  'RPC is not executable by anon through inherited grants'
);
select ok(
  position('AUTH.UID() IS NULL' in upper(pg_get_functiondef('public.check_study_question_answer(bigint,text)'::regprocedure))) > 0,
  'legacy answer endpoint requires an authenticated user before failing closed'
);

select ok(
  position('source_document_sha256 = v_import.source_document_sha256' in lower(pg_get_functiondef('public.publish_study_exam_question_import_automated(bigint,text,text,uuid)'::regprocedure))) > 0
  and position('source_page = v_import.source_page' in lower(pg_get_functiondef('public.publish_study_exam_question_import_automated(bigint,text,text,uuid)'::regprocedure))) > 0
  and position('update public.study_questions' in lower(pg_get_functiondef('public.publish_study_exam_question_import_automated(bigint,text,text,uuid)'::regprocedure))) > 0
  and position('textspacingvalid' in lower(pg_get_functiondef('public.publish_study_exam_question_import_automated(bigint,text,text,uuid)'::regprocedure))) > 0,
  'official question reimport validates text spacing and updates the same PDF question in place'
);
select ok(
  position('license_status' in pg_get_functiondef('public.check_study_question_answer(bigint,text)'::regprocedure)) > 0
  and position('published' in pg_get_functiondef('public.check_study_question_answer(bigint,text)'::regprocedure)) > 0,
  'answer-check RPC filters to published and licensed questions'
);
select ok(
  position('license_proof_url' in lower(pg_get_functiondef('public.check_study_question_answer(bigint,text)'::regprocedure))) > 0,
  'answer-check RPC requires license proof for non-public-domain sources'
);
select ok(
  position('original_content' in lower(pg_get_functiondef('public.check_study_question_answer(bigint,text)'::regprocedure))) > 0
  and position('review_status' in lower(pg_get_functiondef('public.check_study_question_answer(bigint,text)'::regprocedure))) > 0,
  'answer-check RPC only allows reviewed original AI content'
);
select ok(
  exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'study_questions'
      and policyname = 'Read published licensed questions or admin review'
      and cmd = 'SELECT'
      and position('license_proof_url' in lower(qual)) > 0
      and position('review_status' in lower(qual)) > 0
  ),
  'public question SELECT policy enforces proof and reviewed-AI eligibility'
);
select ok(
  exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'study_questions'
      and policyname = 'Admins can insert study questions'
      and cmd = 'INSERT'
      and position('created_by' in lower(with_check)) > 0
      and position('auth.uid()' in lower(with_check)) > 0
      and position('app_metadata' in lower(with_check)) > 0
  ),
  'question insertion requires admin app_metadata and creator identity'
);
select ok(
  not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'study_questions'
      and column_name = 'answer'
  ),
  'answer is not stored on the public study_questions table'
);

select ok(
  not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r','p')
      and (
        has_table_privilege('anon', c.oid, 'TRUNCATE')
        or has_table_privilege('authenticated', c.oid, 'TRUNCATE')
        or has_table_privilege('anon', c.oid, 'REFERENCES')
        or has_table_privilege('authenticated', c.oid, 'REFERENCES')
        or has_table_privilege('anon', c.oid, 'TRIGGER')
        or has_table_privilege('authenticated', c.oid, 'TRIGGER')
        or has_table_privilege('anon', c.oid, 'MAINTAIN')
        or has_table_privilege('authenticated', c.oid, 'MAINTAIN')
      )
  ),
  'client roles have no destructive or maintenance table privileges in public'
);
select ok(
  not exists (
    select 1
    from pg_default_acl d
    cross join lateral aclexplode(d.defaclacl) a
    join pg_namespace n on n.oid = d.defaclnamespace
    where n.nspname = 'public'
      and d.defaclobjtype = 'r'
      and d.defaclrole = 'postgres'::regrole
      and (a.grantee in ('anon'::regrole, 'authenticated'::regrole) or a.grantee = 0)
      and a.privilege_type in ('TRUNCATE','REFERENCES','TRIGGER','MAINTAIN')
  ),
  'postgres does not default-grant table maintenance privileges to client roles'
);

select ok(
  not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.oid in (
        'public.enqueue_push_delivery(jsonb,integer)'::regprocedure,
        'public.enqueue_push_deliveries(jsonb[],integer)'::regprocedure,
        'public.read_push_delivery_retries(integer,integer)'::regprocedure,
        'public.ack_push_delivery_retry(bigint)'::regprocedure,
        'public.reschedule_push_delivery_retry(bigint,jsonb,integer)'::regprocedure,
        'public.fail_push_delivery_retry(bigint,text,text,integer)'::regprocedure,
        'public.verify_push_queue_worker_token(text)'::regprocedure
      )
      and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
  ),
  'push queue SECURITY DEFINER RPCs are not executable by client roles'
);
select ok(
  not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.oid in (
        'public.check_study_question_answer(bigint,text,uuid)'::regprocedure,
        'public.enqueue_push_delivery(jsonb,integer)'::regprocedure,
        'public.enqueue_push_deliveries(jsonb[],integer)'::regprocedure,
        'public.read_push_delivery_retries(integer,integer)'::regprocedure,
        'public.ack_push_delivery_retry(bigint)'::regprocedure,
        'public.reschedule_push_delivery_retry(bigint,jsonb,integer)'::regprocedure,
        'public.fail_push_delivery_retry(bigint,text,text,integer)'::regprocedure,
        'public.verify_push_queue_worker_token(text)'::regprocedure,
        'public.consume_video_lesson_search_quota()'::regprocedure
      )
      and not (p.proconfig @> array['search_path=""']::text[])
  ),
  'audited SECURITY DEFINER functions disable implicit search_path lookup'
);
select ok(
  not exists (
    select 1 from pg_proc p
    where p.oid = 'public.check_study_question_answer(bigint,text,uuid)'::regprocedure
      and has_function_privilege('anon', p.oid, 'EXECUTE')
  )
  and has_function_privilege('authenticated', 'public.check_study_question_answer(bigint,text,uuid)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.check_study_question_answer(bigint,text)', 'EXECUTE'),
  'attempt-bound RPC is authenticated-only and legacy compatibility endpoint is fail-closed'
);


-- Exposed SECURITY DEFINER inventory: only server-attempt creation,
-- attempt-bound answer checking and admin-guarded claim review are client-callable.
select ok(
  not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef
      and has_function_privilege('anon',p.oid,'EXECUTE')
  ),
  'anon cannot execute public SECURITY DEFINER functions'
);
select ok(
  not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef
      and has_function_privilege('authenticated',p.oid,'EXECUTE')
      and p.oid not in (
        'public.begin_study_question_answer_attempts(bigint[])'::regprocedure,
        'public.check_study_question_answer(bigint,text,uuid)'::regprocedure,
        'public.review_radar_ai_tutor_claim(uuid,integer,text,text)'::regprocedure,
        'public.consume_video_lesson_search_quota()'::regprocedure
      )
  ),
  'authenticated cannot execute unexpected public SECURITY DEFINER functions'
);

select ok(
  not exists (
    select 1
    from pg_default_acl d
    cross join lateral aclexplode(d.defaclacl) a
    join pg_namespace n on n.oid = d.defaclnamespace
    where n.nspname = 'public'
      and d.defaclobjtype = 'f'
      and d.defaclrole = 'postgres'::regrole
      and (a.grantee in ('anon'::regrole, 'authenticated'::regrole) or a.grantee = 0)
      and a.privilege_type = 'EXECUTE'
  ),
  'postgres does not default-grant public RPC EXECUTE to clients or PUBLIC'
);
-- PGMQ extension routines are not directly executable by API client roles.
select ok(
  not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'pgmq'
      and (
        has_function_privilege('anon', p.oid, 'EXECUTE')
        or has_function_privilege('authenticated', p.oid, 'EXECUTE')
      )
  ),
  'anon and authenticated cannot execute pgmq functions'
);
select ok(
  not exists (
    select 1
    from pg_default_acl d
    cross join lateral aclexplode(d.defaclacl) a
    join pg_namespace n on n.oid = d.defaclnamespace
    where n.nspname = 'pgmq'
      and d.defaclobjtype = 'f'
      and d.defaclrole = 'postgres'::regrole
      and (a.grantee in ('anon'::regrole, 'authenticated'::regrole) or a.grantee = 0)
      and a.privilege_type = 'EXECUTE'
  ),
  'postgres does not default-grant pgmq function EXECUTE to clients or PUBLIC'
);

-- Service/admin-only push and diagnostics tables: RLS is enabled and client roles have no table grants.
select ok(
  (
    select count(*) = 4
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where (n.nspname, c.relname) in (
      ('private','push_worker_runs'),
      ('public','app_diagnostics'),
      ('public','push_delivery_failures'),
      ('public','push_devices')
    )
      and c.relrowsecurity
  ),
  'push worker and diagnostics tables all have RLS enabled'
);
select ok(
  not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where (n.nspname, c.relname) in (
      ('private','push_worker_runs'),
      ('public','app_diagnostics'),
      ('public','push_delivery_failures'),
      ('public','push_devices')
    )
      and (
        has_table_privilege('anon', c.oid, 'SELECT')
        or has_table_privilege('anon', c.oid, 'INSERT')
        or has_table_privilege('anon', c.oid, 'UPDATE')
        or has_table_privilege('anon', c.oid, 'DELETE')
        or has_table_privilege('authenticated', c.oid, 'SELECT')
        or has_table_privilege('authenticated', c.oid, 'INSERT')
        or has_table_privilege('authenticated', c.oid, 'UPDATE')
        or has_table_privilege('authenticated', c.oid, 'DELETE')
      )
  ),
  'push worker and diagnostics tables grant no direct access to client roles'
);

select ok(
  position('[GABARITO_FINAL_SHA256:' in pg_get_functiondef(
    'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure
  )) > 0
  and position('[GABARITO_FINAL_ANSWER:' in pg_get_functiondef(
    'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure
  )) > 0
  and position('lower(coalesce(v_import.suggested_answer' in lower(pg_get_functiondef(
    'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure
  ))) = 0
  and position('[.]jpg
insert into public.study_questions
  (discipline,topic,difficulty,board,exam_name,exam_year,prompt,options,explanation,source_url,rights_holder,license_status,license_proof_url,published,origin,review_status,rights_basis)
values
  ('Segurança','Fixture RLS','Fácil','Fixture','ER SECURITY TEST licensed',2026,'Prompt for security fixture licensed question','["A","B"]'::jsonb,'Fixture explanation','https://example.com/fixture','Fixture', 'public_domain',null,true,'manual','not_required',null),
  ('Segurança','Fixture RLS','Fácil','Fixture','ER SECURITY TEST reviewed AI',2026,'Prompt for security fixture reviewed AI question','["A","B"]'::jsonb,'Fixture explanation','https://example.com/fixture','EditalRadar','original_content',null,false,'ai_generated','auto_approved',null),
  ('Segurança','Fixture RLS','Fácil','Fixture','ER SECURITY TEST unreviewed AI',2026,'Prompt for security fixture unreviewed AI question','["A","B"]'::jsonb,'Fixture explanation','https://example.com/fixture','EditalRadar','original_content',null,false,'ai_generated','pending',null),
  ('Segurança','Fixture RLS','Fácil','Fixture','ER SECURITY TEST draft',2026,'Prompt for security fixture draft question','["A","B"]'::jsonb,'Fixture explanation','https://example.com/fixture','Fixture','public_domain',null,false,'manual','not_required',null),
  ('Segurança','Fixture RLS','Fácil','FGV','ER SECURITY TEST official exam',2026,'Prompt for official exam fixture question','["A","B","C","D"]'::jsonb,'Official answer fixture','https://conhecimento.fgv.br/concursos/teste','FGV','official_publication',null,true,'exam_import','auto_approved','official_publication');

insert into public.study_question_answers (question_id,answer,explanation)
select id,'A','Fixture answer explanation'
from public.study_questions
where exam_name like 'ER SECURITY TEST%';

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select is(
  (select count(*) from public.study_questions where exam_name like 'ER SECURITY TEST%'),
  2::bigint,
  'anon sees only published licensed manual or official-PDF fixtures, never AI-generated fixtures'
);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","app_metadata":{}}';
select is(
  (select count(*) from public.study_questions where exam_name like 'ER SECURITY TEST%'),
  2::bigint,
  'authenticated non-admin sees only published licensed manual or official-PDF fixtures, never AI-generated fixtures'
);
select is(
  (select count(*) from public.study_question_answers),
  0::bigint,
  'authenticated non-admin cannot read answer rows'
);
select throws_ok(
  'select public.check_study_question_answer((select id from public.study_questions where exam_name=''ER SECURITY TEST licensed''), ''A'')',
  '55000',
  'A correção exige uma tentativa emitida pelo servidor. Atualize o aplicativo.',
  'legacy RPC cannot reveal an eligible answer without a server-issued attempt'
);
select throws_ok(
  'select public.check_study_question_answer((select id from public.study_questions where exam_name=''ER SECURITY TEST licensed''), ''B'')',
  '55000',
  'A correção exige uma tentativa emitida pelo servidor. Atualize o aplicativo.',
  'legacy RPC cannot probe an incorrect alternative either'
);
select throws_ok(
  'select public.check_study_question_answer((select id from public.study_questions where exam_name=''ER SECURITY TEST draft''), ''A'')',
  '22023',
  'Questão não elegível para correção.',
  'legacy RPC rejects an unpublished draft'
);
select throws_ok(
  'select public.check_study_question_answer((select id from public.study_questions where exam_name=''ER SECURITY TEST unreviewed AI''), ''A'')',
  '22023',
  'Questão não elegível para correção.',
  'legacy RPC rejects unreviewed AI content'
);
select throws_ok(
  'select public.check_study_question_answer((select id from public.study_questions where exam_name=''ER SECURITY TEST reviewed AI''), ''A'')',
  '22023',
  'Questão não elegível para correção.',
  'legacy RPC rejects unpublished reviewed AI content'
);
select throws_ok(
  'select public.check_study_question_answer((select id from public.study_questions where exam_name=''ER SECURITY TEST official exam''), ''a'')',
  '55000',
  'A correção exige uma tentativa emitida pelo servidor. Atualize o aplicativo.',
  'legacy RPC cannot reveal official exam answers without a server-issued attempt'
);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","app_metadata":{"role":"admin"}}';
select is(
  (select count(*) from public.study_questions where exam_name like 'ER SECURITY TEST%'),
  5::bigint,
  'admin sees all fixtures including unpublished and unreviewed'
);
select is(
  (select count(*) from public.study_question_answers),
  5::bigint,
  'admin can read fixture answers'
);
reset role;

select * from finish();
rollback;
 in pg_get_functiondef(
    'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure
  )) > 0
  and position('lpad(v_import.source_page::text' in lower(pg_get_functiondef(
    'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure
  ))) > 0
  and position('answer_key_document_sha256' in lower(pg_get_functiondef(
    'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure
  ))) > 0
  and position('proofquestionpageimagepaths' in lower(pg_get_functiondef(
    'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure
  ))) > 0
  and position('published = false' in lower(pg_get_functiondef(
    'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure
  ))) > 0
  and position('published = true' in lower(pg_get_functiondef(
    'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure
  ))) = 0,
  'remediation binds the manually confirmed answer to the official answer-key hash, validates source-PDF image paths, and preserves every page image'
);

-- Behavioral RLS/RPC checks with transaction-local fixtures. All rows roll back below.
insert into public.study_questions
  (discipline,topic,difficulty,board,exam_name,exam_year,prompt,options,explanation,source_url,rights_holder,license_status,license_proof_url,published,origin,review_status,rights_basis)
values
  ('Segurança','Fixture RLS','Fácil','Fixture','ER SECURITY TEST licensed',2026,'Prompt for security fixture licensed question','["A","B"]'::jsonb,'Fixture explanation','https://example.com/fixture','Fixture', 'public_domain',null,true,'manual','not_required',null),
  ('Segurança','Fixture RLS','Fácil','Fixture','ER SECURITY TEST reviewed AI',2026,'Prompt for security fixture reviewed AI question','["A","B"]'::jsonb,'Fixture explanation','https://example.com/fixture','EditalRadar','original_content',null,false,'ai_generated','auto_approved',null),
  ('Segurança','Fixture RLS','Fácil','Fixture','ER SECURITY TEST unreviewed AI',2026,'Prompt for security fixture unreviewed AI question','["A","B"]'::jsonb,'Fixture explanation','https://example.com/fixture','EditalRadar','original_content',null,false,'ai_generated','pending',null),
  ('Segurança','Fixture RLS','Fácil','Fixture','ER SECURITY TEST draft',2026,'Prompt for security fixture draft question','["A","B"]'::jsonb,'Fixture explanation','https://example.com/fixture','Fixture','public_domain',null,false,'manual','not_required',null),
  ('Segurança','Fixture RLS','Fácil','FGV','ER SECURITY TEST official exam',2026,'Prompt for official exam fixture question','["A","B","C","D"]'::jsonb,'Official answer fixture','https://conhecimento.fgv.br/concursos/teste','FGV','official_publication',null,true,'exam_import','auto_approved','official_publication');

insert into public.study_question_answers (question_id,answer,explanation)
select id,'A','Fixture answer explanation'
from public.study_questions
where exam_name like 'ER SECURITY TEST%';

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select is(
  (select count(*) from public.study_questions where exam_name like 'ER SECURITY TEST%'),
  2::bigint,
  'anon sees only published licensed manual or official-PDF fixtures, never AI-generated fixtures'
);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","app_metadata":{}}';
select is(
  (select count(*) from public.study_questions where exam_name like 'ER SECURITY TEST%'),
  2::bigint,
  'authenticated non-admin sees only published licensed manual or official-PDF fixtures, never AI-generated fixtures'
);
select is(
  (select count(*) from public.study_question_answers),
  0::bigint,
  'authenticated non-admin cannot read answer rows'
);
select throws_ok(
  'select public.check_study_question_answer((select id from public.study_questions where exam_name=''ER SECURITY TEST licensed''), ''A'')',
  '55000',
  'A correção exige uma tentativa emitida pelo servidor. Atualize o aplicativo.',
  'legacy RPC cannot reveal an eligible answer without a server-issued attempt'
);
select throws_ok(
  'select public.check_study_question_answer((select id from public.study_questions where exam_name=''ER SECURITY TEST licensed''), ''B'')',
  '55000',
  'A correção exige uma tentativa emitida pelo servidor. Atualize o aplicativo.',
  'legacy RPC cannot probe an incorrect alternative either'
);
select throws_ok(
  'select public.check_study_question_answer((select id from public.study_questions where exam_name=''ER SECURITY TEST draft''), ''A'')',
  '22023',
  'Questão não elegível para correção.',
  'legacy RPC rejects an unpublished draft'
);
select throws_ok(
  'select public.check_study_question_answer((select id from public.study_questions where exam_name=''ER SECURITY TEST unreviewed AI''), ''A'')',
  '22023',
  'Questão não elegível para correção.',
  'legacy RPC rejects unreviewed AI content'
);
select throws_ok(
  'select public.check_study_question_answer((select id from public.study_questions where exam_name=''ER SECURITY TEST reviewed AI''), ''A'')',
  '22023',
  'Questão não elegível para correção.',
  'legacy RPC rejects unpublished reviewed AI content'
);
select throws_ok(
  'select public.check_study_question_answer((select id from public.study_questions where exam_name=''ER SECURITY TEST official exam''), ''a'')',
  '55000',
  'A correção exige uma tentativa emitida pelo servidor. Atualize o aplicativo.',
  'legacy RPC cannot reveal official exam answers without a server-issued attempt'
);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","app_metadata":{"role":"admin"}}';
select is(
  (select count(*) from public.study_questions where exam_name like 'ER SECURITY TEST%'),
  5::bigint,
  'admin sees all fixtures including unpublished and unreviewed'
);
select is(
  (select count(*) from public.study_question_answers),
  5::bigint,
  'admin can read fixture answers'
);
reset role;

select * from finish();
rollback;

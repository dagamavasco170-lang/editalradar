-- Security contract checks for the study answer key and official exam sources.
-- Catalog-only assertions: no production data is read or modified.
begin;

select plan(120);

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
        'public.consume_video_lesson_search_quota()'::regprocedure,
        'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure
      )
      and not exists (
         select 1
         from unnest(coalesce(p.proconfig, array[]::text[])) setting
         where setting like 'search_path=%'
           and length(trim(both ' ' from substring(setting from length('search_path=') + 1))) > 0
       )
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
-- attempt-bound answer checking, admin-guarded claim review and admin-only exam remediation are client-callable.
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
        'public.consume_video_lesson_search_quota()'::regprocedure,
        'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure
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
  and position('lpad(v_import.source_page::text' in lower(pg_get_functiondef(
    'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure
  ))) > 0
  and position('answer_key_document_sha256' in lower(pg_get_functiondef(
    'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure
  ))) > 0
  and position('proofquestionpageimagepaths' in lower(pg_get_functiondef(
    'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure
  ))) > 0
  and position('v_expected_image_paths' in lower(pg_get_functiondef(
    'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure
  ))) > 0
  and position('array_agg(distinct image_path' in lower(pg_get_functiondef(
    'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure
  ))) > 0
  and position('published = false' in lower(pg_get_functiondef(
    'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure
  ))) > 0
  and position('published = true' in lower(pg_get_functiondef(
    'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure
  ))) = 0,
  'remediation binds the manually confirmed answer to the official answer-key hash, validates source-PDF image paths, preserves every page image, and never publishes'
);

select ok(
  not has_function_privilege(
    'anon',
    'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure,
    'EXECUTE'
  )
  and not has_table_privilege(
    'anon',
    'public.study_exam_question_import_remediation_audit',
    'SELECT'
  )
  and has_table_privilege(
    'authenticated',
    'public.study_exam_question_import_remediation_audit',
    'SELECT'
  ),
  'remediation endpoint is unavailable to anon and audit snapshots are admin-filtered by RLS'
);

-- Behavioral RLS/RPC checks with transaction-local fixtures. All rows roll back below.
insert into public.study_questions
  (discipline,topic,difficulty,board,exam_name,exam_year,prompt,options,explanation,source_url,rights_holder,license_status,license_proof_url,published,origin,review_status,rights_basis)
values
  ('Segurança','Fixture RLS','Fácil','Fixture','ER SECURITY TEST licensed',2026,'Prompt for security fixture licensed question','["A","B"]'::jsonb,'Fixture explanation','https://example.com/fixture','Fixture','public_domain',null,true,'manual','not_required',null),
  ('Segurança','Fixture RLS','Fácil','Fixture','ER SECURITY TEST reviewed AI',2026,'Prompt for security fixture reviewed AI question','["A","B"]'::jsonb,'Fixture explanation','https://example.com/fixture','EditalRadar','original_content',null,false,'ai_generated','auto_approved',null),
  ('Segurança','Fixture RLS','Fácil','Fixture','ER SECURITY TEST unreviewed AI',2026,'Prompt for security fixture unreviewed AI question','["A","B"]'::jsonb,'Fixture explanation','https://example.com/fixture','EditalRadar','original_content',null,false,'ai_generated','pending',null),
  ('Segurança','Fixture RLS','Fácil','Fixture','ER SECURITY TEST draft',2026,'Prompt for security fixture draft question','["A","B"]'::jsonb,'Fixture explanation','https://example.com/fixture','Fixture','public_domain',null,false,'manual','not_required',null),
  ('Segurança','Fixture RLS','Fácil','FGV','ER SECURITY TEST official exam',2026,'Prompt for official exam fixture question','["A","B","C","D"]'::jsonb,'Official answer fixture','https://conhecimento.fgv.br/concursos/teste','FGV','official_publication',null,true,'exam_import','admin_approved','official_publication');

insert into public.study_question_answers (question_id,answer,explanation)
select id,'A','Fixture answer explanation'
from public.study_questions
where exam_name like 'ER SECURITY TEST%';

insert into auth.users (
  id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  '22222222-2222-2222-2222-222222222222'::uuid,
  'authenticated',
  'authenticated',
  'editalradar-approval-test-admin@example.invalid',
  '{"role":"admin"}'::jsonb,
  '{}'::jsonb,
  now(),
  now()
)
on conflict (id) do nothing;

insert into auth.users (
  id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  '33333333-3333-3333-3333-333333333333'::uuid,
  'authenticated',
  'authenticated',
  'editalradar-approval-test-admin-two@example.invalid',
  '{"role":"admin"}'::jsonb,
  '{}'::jsonb,
  now(),
  now()
)
on conflict (id) do nothing;

insert into public.study_questions (
  board, exam_name, exam_year, discipline, topic, difficulty,
  prompt, options, source_url, rights_holder, license_status,
  published, origin, review_status, reviewed_at, rights_basis,
  source_document_sha256, source_page, source_question_number,
  source_fingerprint
) values
  (
    'FGV', 'ER APPEND ONLY APPROVAL TEST', 2026, 'Segurança', 'Fixture auditável',
    'Fácil',
    'Enunciado de teste para conferir a aprovação humana imutável da questão oficial.',
    '[{"id":"a","text":"Alternativa correta de teste."},{"id":"b","text":"Alternativa incorreta de teste."}]'::jsonb,
    'https://conhecimento.fgv.br/provas/er-approval-test.pdf', 'FGV',
    'official_publication', false, 'exam_import', 'manual_review', null,
    'official_publication', repeat('a',64), 3, 17, repeat('c',64)
  ),
  (
    'FGV', 'ER LEGACY APPROVAL TEST', 2026, 'Segurança', 'Fixture legado',
    'Fácil',
    'Enunciado legado que precisa retornar à fila para nova aprovação administrativa.',
    '[{"id":"a","text":"Alternativa correta legada."},{"id":"b","text":"Alternativa incorreta legada."}]'::jsonb,
    'https://conhecimento.fgv.br/provas/er-legacy-test.pdf', 'FGV',
    'official_publication', false, 'exam_import', 'admin_approved', now(),
    'official_publication', repeat('d',64), 4, 18, repeat('e',64)
  );

insert into public.study_exam_question_imports (
  published_question_id, board, exam_name, exam_year, discipline, topic, difficulty,
  question_format, role_name, source_url, exam_pdf_url,
  source_document_sha256, source_page, source_question_number,
  prompt, options, suggested_answer, fingerprint, rights_basis,
  official_release_verified, rights_holder, license_proof_url,
  source_terms_url, source_restrictions, source_license, source_attribution,
  rights_review_status, status, review_notes, created_by,
  gabarito_source_url, gabarito_document_sha256, auto_validation_evidence
) values (
  (select id from public.study_questions where exam_name = 'ER APPEND ONLY APPROVAL TEST'),
  'FGV', 'ER APPEND ONLY APPROVAL TEST', 2026, 'Segurança', 'Fixture auditável',
  'Fácil', 'multiple_choice', 'Analista',
  'https://conhecimento.fgv.br/concursos/er-approval-test',
  'https://conhecimento.fgv.br/provas/er-approval-test.pdf',
  repeat('a',64), 3, 17,
  'Enunciado de teste para conferir a aprovação humana imutável da questão oficial.',
  '[{"id":"a","text":"Alternativa correta de teste."},{"id":"b","text":"Alternativa incorreta de teste."}]'::jsonb,
  'a', repeat('c',64), 'official_publication', true, 'FGV', null,
  null, '', 'official_publication',
  'FGV — publicação oficial de teste',
  'not_reviewed', 'pending', '', '22222222-2222-2222-2222-222222222222'::uuid,
  'https://conhecimento.fgv.br/gabaritos/er-approval-test.pdf',
  repeat('b',64),
  jsonb_build_object('originalExtractionFingerprint',repeat('c',64))
);

insert into public.study_exam_question_imports (
  published_question_id, board, exam_name, exam_year, discipline, topic, difficulty,
  question_format, role_name, source_url, exam_pdf_url,
  source_document_sha256, source_page, source_question_number,
  prompt, options, suggested_answer, fingerprint, rights_basis,
  official_release_verified, rights_holder, license_proof_url,
  source_terms_url, source_restrictions, source_license, source_attribution,
  rights_review_status, status, review_notes, created_by, reviewed_by, reviewed_at,
  gabarito_source_url, gabarito_document_sha256, auto_validation_evidence
) values (
  (select id from public.study_questions where exam_name = 'ER LEGACY APPROVAL TEST'),
  'FGV', 'ER LEGACY APPROVAL TEST', 2026, 'Segurança', 'Fixture legado',
  'Fácil', 'multiple_choice', 'Analista',
  'https://conhecimento.fgv.br/concursos/er-legacy-test',
  'https://conhecimento.fgv.br/provas/er-legacy-test.pdf',
  repeat('d',64), 4, 18,
  'Enunciado legado que precisa retornar à fila para nova aprovação administrativa.',
  '[{"id":"a","text":"Alternativa correta legada."},{"id":"b","text":"Alternativa incorreta legada."}]'::jsonb,
  'a', repeat('e',64), 'official_publication', true, 'FGV', null,
  null, '', 'official_publication', 'FGV — publicação oficial de teste',
  'accepted', 'pending', 'Aprovação legada anterior ao evento imutável.',
  '22222222-2222-2222-2222-222222222222'::uuid,
  '22222222-2222-2222-2222-222222222222'::uuid, now(),
  'https://conhecimento.fgv.br/gabaritos/er-legacy-test.pdf',
  repeat('b',64),
  jsonb_build_object(
    'originalExtractionFingerprint',repeat('e',64),
    'approvalEventId',999999
  )
);

-- Automated validation also populates reviewed_at. It must not be mistaken for
-- a legacy human approval or cleared by the requeue migration.
update public.study_exam_question_imports
   set reviewed_at = now(),
       auto_reviewed_at = now()
 where exam_name = 'ER APPEND ONLY APPROVAL TEST';

select is(
  public.requeue_legacy_study_exam_question_import_reviews(),
  1,
  'migration requeues legacy pending reviews without immutable approval events'
);
select ok(
  (select reviewed_by is null
      and reviewed_at is null
      and review_notes like '%REVISÃO LEGADA REENCAMINHADA%'
      and not (auto_validation_evidence ? 'approvalEventId')
   from public.study_exam_question_imports
   where exam_name = 'ER LEGACY APPROVAL TEST')
  and (select review_status = 'manual_review' and reviewed_at is null
       from public.study_questions
       where exam_name = 'ER LEGACY APPROVAL TEST'),
  'legacy review metadata is preserved in notes and the linked unpublished question returns to manual review'
);
select ok(
  (select reviewed_at is not null
      and auto_reviewed_at is not null
   from public.study_exam_question_imports
   where exam_name = 'ER APPEND ONLY APPROVAL TEST'),
  'automated review timestamps are preserved and are not reclassified as legacy human approval'
);

create temporary table er_direct_update_attempts
on commit drop as
select id from public.study_questions where false;
grant insert, select on er_direct_update_attempts to authenticated;

create temporary table er_approval_context on commit drop as
with selected_import as (
  select *
    from public.study_exam_question_imports
   where source_document_sha256 = repeat('a',64)
     and exam_name = 'ER APPEND ONLY APPROVAL TEST'
),
payload as (
  select
    selected_import.id as import_id,
    jsonb_build_object(
      'prompt', selected_import.prompt,
      'options', selected_import.options,
      'answer', 'a',
      'explanation', 'Explicação validada para o teste de aprovação imutável.',
      'answerKeyUrl', selected_import.gabarito_source_url,
      'answerKeySha256', selected_import.gabarito_document_sha256,
      'sourceDocumentSha256', selected_import.source_document_sha256,
      'sourcePage', selected_import.source_page,
      'sourceQuestionNumber', selected_import.source_question_number,
      'board', selected_import.board,
      'examName', selected_import.exam_name,
      'examYear', selected_import.exam_year,
      'originalExtractionFingerprint', selected_import.auto_validation_evidence ->> 'originalExtractionFingerprint',
      'correctedFingerprint', public.fingerprint_official_exam_question(
        selected_import.prompt, selected_import.options
      ),
      'remediationAuditId', null
    ) as payload,
    'Conferi integralmente enunciado, alternativas, pontuação, numeração e gabarito no documento oficial arquivado para a aprovação de teste.'::text as review_notes
  from selected_import
)
select
  import_id,
  payload::text as content_json,
  encode(extensions.digest(convert_to(payload::text,'UTF8'),'sha256'),'hex') as content_sha256,
  review_notes
from payload;

create temporary table er_approval_context_original on commit drop as
select * from er_approval_context;

grant select on er_approval_context, er_approval_context_original to authenticated;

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
  (select count(*) from public.study_exam_question_import_remediation_audit),
  0::bigint,
  'authenticated non-admin cannot read remediation snapshots'
);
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
select is(
  (select count(*)::bigint
     from public.study_exam_question_imports import_row
     join public.study_questions question
       on question.id = import_row.published_question_id
    where import_row.id = (select import_id from er_approval_context)),
  1::bigint,
  'admin can select the explicit linked unpublished official question'
);
select is(
  (select question.origin::text
     from public.study_exam_question_imports import_row
     join public.study_questions question on question.id = import_row.published_question_id
    where import_row.id = (select import_id from er_approval_context)),
  'exam_import',
  'approval fixture linked question has official import origin'
);
select is(
  (select question.source_document_sha256::text
     from public.study_exam_question_imports import_row
     join public.study_questions question on question.id = import_row.published_question_id
    where import_row.id = (select import_id from er_approval_context)),
  repeat('a',64),
  'approval fixture linked question uses the exact proof PDF SHA-256'
);
select is(
  (select question.source_page::integer
     from public.study_exam_question_imports import_row
     join public.study_questions question on question.id = import_row.published_question_id
    where import_row.id = (select import_id from er_approval_context)),
  3,
  'approval fixture linked question uses the exact source page'
);
select is(
  (select question.source_question_number::integer
     from public.study_exam_question_imports import_row
     join public.study_questions question on question.id = import_row.published_question_id
    where import_row.id = (select import_id from er_approval_context)),
  17,
  'approval fixture linked question uses the exact source question number'
);
select is(
  (select question.board::text
     from public.study_exam_question_imports import_row
     join public.study_questions question on question.id = import_row.published_question_id
    where import_row.id = (select import_id from er_approval_context)),
  'FGV',
  'approval fixture linked question uses the exact exam board'
);
select is(
  (select question.exam_name::text
     from public.study_exam_question_imports import_row
     join public.study_questions question on question.id = import_row.published_question_id
    where import_row.id = (select import_id from er_approval_context)),
  'ER APPEND ONLY APPROVAL TEST',
  'approval fixture linked question uses the exact exam identity'
);
select is(
  (select question.exam_year::integer
     from public.study_exam_question_imports import_row
     join public.study_questions question on question.id = import_row.published_question_id
    where import_row.id = (select import_id from er_approval_context)),
  2026,
  'approval fixture linked question uses the exact exam year'
);
select is(
  (select question.source_url::text
     from public.study_exam_question_imports import_row
     join public.study_questions question on question.id = import_row.published_question_id
    where import_row.id = (select import_id from er_approval_context)),
  'https://conhecimento.fgv.br/provas/er-approval-test.pdf',
  'approval fixture linked question points to the exact PDF URL'
);
select is(
  (select question.published
     from public.study_exam_question_imports import_row
     join public.study_questions question on question.id = import_row.published_question_id
    where import_row.id = (select import_id from er_approval_context)),
  false,
  'approval fixture linked question is unpublished'
);
select is(
  (select question.review_status::text
     from public.study_exam_question_imports import_row
     join public.study_questions question on question.id = import_row.published_question_id
    where import_row.id = (select import_id from er_approval_context)),
  'manual_review',
  'approval fixture linked question is awaiting manual review'
);
select ok(
  (select public.approve_study_exam_question_import(
      import_id, content_json, content_sha256, review_notes
    ) > 0
   from er_approval_context),
  'admin approval RPC records an immutable exact-content event'
);
select is(
  (select count(*) from public.study_exam_question_import_approval_events
    where import_id = (select import_id from er_approval_context)),
  1::bigint,
  'admin approval creates exactly one append-only event'
);
select ok(
  exists (
    select 1
      from public.study_exam_question_imports import_row
      join public.study_questions question
        on question.id = import_row.published_question_id
      join public.study_exam_question_import_approval_events event
        on event.id = nullif(import_row.auto_validation_evidence ->> 'approvalEventId','')::bigint
     where import_row.id = (select import_id from er_approval_context)
       and question.prompt = import_row.prompt
       and question.options = import_row.options
       and question.source_fingerprint = import_row.fingerprint
       and question.source_fingerprint = event.corrected_fingerprint
  ),
  'approval keeps the linked question content and source fingerprint synchronized with the approved manifest'
);
select ok(
  (select event.content_sha256 =
      encode(extensions.digest(convert_to(event.content_json,'UTF8'),'sha256'),'hex')
     and event.actor_id = '22222222-2222-2222-2222-222222222222'::uuid
     and event.corrected_fingerprint = public.fingerprint_official_exam_question(
       event.content_payload ->> 'prompt', event.content_payload -> 'options'
     )
   from public.study_exam_question_import_approval_events event
   where event.import_id = (select import_id from er_approval_context)),
  'approval event stores the exact JSON digest, actor and corrected fingerprint'
);
select is(
  (select public.approve_study_exam_question_import(
      import_id, content_json, content_sha256, review_notes
    )
   from er_approval_context),
  (select id from public.study_exam_question_import_approval_events
    where import_id = (select import_id from er_approval_context)),
  'replaying the same unconsumed approval returns the existing event id'
);
select throws_ok(
  $$select public.approve_study_exam_question_import(
      import_id, content_json, repeat('f',64), review_notes
    ) from er_approval_context$$,
  '22023',
  'O digest não corresponde ao conteúdo exato da aprovação.',
  'approval rejects a tampered content digest before changing the manifest'
);
select is(
  (select status from public.study_exam_question_imports
    where id = (select import_id from er_approval_context)),
  'pending',
  'approval records human review but never publishes the question'
);
select ok(
  (select reviewed_by = '22222222-2222-2222-2222-222222222222'::uuid
      and published_question_id = (
        select id from public.study_questions
         where exam_name = 'ER APPEND ONLY APPROVAL TEST'
      )
   from public.study_exam_question_imports
   where id = (select import_id from er_approval_context)),
  'approval persists reviewer identity and preserves the explicit linked question id'
);
select is(
  (select count(*) from public.study_exam_question_import_approval_consumptions
    where import_id = (select import_id from er_approval_context)),
  0::bigint,
  'approval event remains unconsumed until the server publication transaction'
);
with changed as (
  update public.study_questions
     set prompt = 'Tentativa de edição direta sem remediação auditável.',
         source_fingerprint = repeat('f',64)
   where id = (
     select published_question_id
       from public.study_exam_question_imports
      where id = (select import_id from er_approval_context)
   )
   returning id
)
insert into er_direct_update_attempts (id)
select id from changed;

select is(
  (select count(*) from er_direct_update_attempts),
  0::bigint,
  'admin cannot edit a linked official question directly outside the audited RPCs'
);
select ok(
  not (select prosecdef from pg_proc
       where oid = 'public.remediate_study_exam_question_import(bigint,text,jsonb,text,text,text,text[],boolean)'::regprocedure)
  and not (select prosecdef from pg_proc
       where oid = 'public.approve_study_exam_question_import(bigint,text,text,text)'::regprocedure)
  and not (select prosecdef from pg_proc
       where oid = 'public.publish_study_exam_question_import_automated(bigint,text,text,uuid)'::regprocedure),
  'remediation, approval and publication RPCs are SECURITY INVOKER'
);
reset role;

-- A different reviewer appends a newer content event. Replaying the first
-- reviewer's earlier payload must append a successor, never reactivate event 1.
update er_approval_context
   set content_json = (
     with current_payload as (
       select content_json::jsonb as payload
         from er_approval_context
     ),
     revised as (
       select payload || jsonb_build_object(
         'prompt', (payload ->> 'prompt') || ' Revisão adicional do segundo administrador.',
         'correctedFingerprint', public.fingerprint_official_exam_question(
           (payload ->> 'prompt') || ' Revisão adicional do segundo administrador.',
           payload -> 'options'
         )
       ) as payload
       from current_payload
     )
     select payload::text from revised
   );
update er_approval_context
   set content_sha256 = encode(
     extensions.digest(convert_to(content_json,'UTF8'),'sha256'),
     'hex'
   );

set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","app_metadata":{"role":"admin"}}';
select ok(
  (select public.approve_study_exam_question_import(
      import_id, content_json, content_sha256, review_notes
    ) > 0
   from er_approval_context),
  'a second administrator can append a newer approval event'
);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","app_metadata":{"role":"admin"}}';
select ok(
  (select public.approve_study_exam_question_import(
      import_id, content_json, content_sha256, review_notes
    ) > 0
   from er_approval_context_original),
  'an earlier same-actor approval replay appends a new event when a newer event already exists'
);
select ok(
  (select count(*) = 3
     from public.study_exam_question_import_approval_events
    where import_id = (select import_id from er_approval_context_original))
  and exists (
    select 1
      from public.study_exam_question_import_approval_events latest
      join public.study_exam_question_import_approval_events previous
        on previous.id = latest.supersedes_event_id
      join er_approval_context_original original
        on original.content_sha256 = latest.content_sha256
     where latest.import_id = original.import_id
       and latest.id = (
         select max(id)
           from public.study_exam_question_import_approval_events
          where import_id = original.import_id
       )
       and previous.actor_id = '33333333-3333-3333-3333-333333333333'::uuid
       and latest.actor_id = '22222222-2222-2222-2222-222222222222'::uuid
       and previous.id = (
         select max(id)
           from public.study_exam_question_import_approval_events
          where import_id = original.import_id and id < latest.id
       )
  ),
  'superseding approval event links to the latest predecessor and preserves the original reviewer payload'
);
select is(
  (select public.approve_study_exam_question_import(
      import_id, content_json, content_sha256, review_notes
    )
   from er_approval_context_original),
  (select max(id)
     from public.study_exam_question_import_approval_events
    where import_id = (select import_id from er_approval_context_original)),
  'retrying the new latest approval remains idempotent'
);
select ok(
  not exists (
    select 1
      from public.study_exam_question_imports import_row
     where import_row.status in ('pending','quarantined')
       and (
         import_row.reviewed_by is not null
         or (import_row.reviewed_at is not null and import_row.auto_reviewed_at is null)
       )
       and not exists (
         select 1
           from public.study_exam_question_import_approval_events event
          where event.import_id = import_row.id
       )
  ),
  'no pending or quarantined legacy review remains marked as reviewed without an approval event'
);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","app_metadata":{},"user_metadata":{"role":"admin"}}';
select is(
  (select count(*) from public.study_questions where exam_name like 'ER SECURITY TEST%'),
  2::bigint,
  'user_metadata role claim cannot grant admin visibility'
);
select throws_ok(
  $$select public.remediate_study_exam_question_import(
    999999,
    'Prompt fixture com mais de vinte caracteres',
    '[{"id":"a","text":"Alternativa A"},{"id":"b","text":"Alternativa B"}]'::jsonb,
    'a',
    'Explicação de teste',
    'Conferência humana de teste com mais de oitenta caracteres para validar a proteção de autorização.',
    array['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/page-0001.jpg'],
    true
  )$$,
  '42501',
  'Apenas administradores podem remediar questões em quarentena.',
  'authenticated non-admin cannot invoke official-question remediation'
);
reset role;
select throws_ok(
  $$update public.study_exam_question_import_approval_events
       set review_notes = 'alterado'
     where import_id = (select import_id from er_approval_context)$$,
  '42501',
  'O histórico de remediação é imutável.',
  'approval events cannot be updated'
);
select throws_ok(
  $$delete from public.study_exam_question_import_approval_events
     where import_id = (select import_id from er_approval_context)$$,
  '42501',
  'O histórico de remediação é imutável.',
  'approval events cannot be deleted'
);
select ok(
  not has_table_privilege('authenticated','public.study_exam_question_import_approval_events','UPDATE')
  and not has_table_privilege('authenticated','public.study_exam_question_import_approval_events','DELETE')
  and not has_table_privilege('anon','public.study_exam_question_import_approval_events','SELECT'),
  'client roles cannot mutate approval events and anon cannot read them'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","app_metadata":{}}';
select is(
  (select count(*) from public.study_exam_question_import_approval_events
    where import_id = (select import_id from er_approval_context)),
  0::bigint,
  'authenticated non-admin cannot read human approval events'
);
select throws_ok(
  $$select public.approve_study_exam_question_import(
      import_id, content_json, content_sha256, review_notes
    ) from er_approval_context$$,
  '42501',
  'Apenas administradores podem aprovar importações oficiais.',
  'authenticated non-admin cannot record an approval event'
);

reset role;

-- Exercise the actual SQL boundary, not only catalog grants, for every
-- operational table. These statements run under client roles and remain
-- inside this transaction, which is rolled back at the end.
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok($$select * from public.app_diagnostics limit 0$$, '42501', 'permission denied for table app_diagnostics', 'anon cannot read app_diagnostics directly');
select throws_ok($$insert into public.app_diagnostics default values$$, '42501', 'permission denied for table app_diagnostics', 'anon cannot insert into app_diagnostics');
select throws_ok($$delete from public.app_diagnostics where false$$, '42501', 'permission denied for table app_diagnostics', 'anon cannot delete from app_diagnostics');
select throws_ok($$select * from public.push_devices limit 0$$, '42501', 'permission denied for table push_devices', 'anon cannot read push_devices directly');
select throws_ok($$insert into public.push_devices default values$$, '42501', 'permission denied for table push_devices', 'anon cannot insert into push_devices');
select throws_ok($$delete from public.push_devices where false$$, '42501', 'permission denied for table push_devices', 'anon cannot delete from push_devices');
select throws_ok($$select * from public.push_delivery_failures limit 0$$, '42501', 'permission denied for table push_delivery_failures', 'anon cannot read push_delivery_failures directly');
select throws_ok($$insert into public.push_delivery_failures default values$$, '42501', 'permission denied for table push_delivery_failures', 'anon cannot insert into push_delivery_failures');
select throws_ok($$delete from public.push_delivery_failures where false$$, '42501', 'permission denied for table push_delivery_failures', 'anon cannot delete from push_delivery_failures');
select throws_ok($$select * from private.push_worker_runs limit 0$$, '42501', 'permission denied for schema private', 'anon cannot read private.push_worker_runs directly');
select throws_ok($$insert into private.push_worker_runs default values$$, '42501', 'permission denied for schema private', 'anon cannot insert into private.push_worker_runs');
select throws_ok($$delete from private.push_worker_runs where false$$, '42501', 'permission denied for schema private', 'anon cannot delete from private.push_worker_runs');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated"}';
select throws_ok($$select * from public.app_diagnostics limit 0$$, '42501', 'permission denied for table app_diagnostics', 'authenticated cannot read app_diagnostics directly');
select throws_ok($$insert into public.app_diagnostics default values$$, '42501', 'permission denied for table app_diagnostics', 'authenticated cannot insert into app_diagnostics');
select throws_ok($$delete from public.app_diagnostics where false$$, '42501', 'permission denied for table app_diagnostics', 'authenticated cannot delete from app_diagnostics');
select throws_ok($$select * from public.push_devices limit 0$$, '42501', 'permission denied for table push_devices', 'authenticated cannot read push_devices directly');
select throws_ok($$insert into public.push_devices default values$$, '42501', 'permission denied for table push_devices', 'authenticated cannot insert into push_devices');
select throws_ok($$delete from public.push_devices where false$$, '42501', 'permission denied for table push_devices', 'authenticated cannot delete from push_devices');
select throws_ok($$select * from public.push_delivery_failures limit 0$$, '42501', 'permission denied for table push_delivery_failures', 'authenticated cannot read push_delivery_failures directly');
select throws_ok($$insert into public.push_delivery_failures default values$$, '42501', 'permission denied for table push_delivery_failures', 'authenticated cannot insert into push_delivery_failures');
select throws_ok($$delete from public.push_delivery_failures where false$$, '42501', 'permission denied for table push_delivery_failures', 'authenticated cannot delete from push_delivery_failures');
select throws_ok($$select * from private.push_worker_runs limit 0$$, '42501', 'permission denied for table push_worker_runs', 'authenticated cannot read private.push_worker_runs directly');
select throws_ok($$insert into private.push_worker_runs default values$$, '42501', 'permission denied for table push_worker_runs', 'authenticated cannot insert into private.push_worker_runs');
select throws_ok($$delete from private.push_worker_runs where false$$, '42501', 'permission denied for table push_worker_runs', 'authenticated cannot delete from private.push_worker_runs');
reset role;


-- Session and malformed-claim boundaries: privileges must follow the current
-- authenticated JWT, not a previous admin context or user-controlled metadata.
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","app_metadata":{"role":"admin"}}';
select is(
  (select count(*) from public.study_questions where exam_name like 'ER SECURITY TEST%'),
  5::bigint,
  'first admin session sees all security fixtures'
);
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","app_metadata":{},"user_metadata":{"role":"admin"}}';
select is(
  (select count(*) from public.study_questions where exam_name like 'ER SECURITY TEST%'),
  2::bigint,
  'switching from admin to ordinary user immediately removes admin visibility'
);
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","app_metadata":{"role":"admin"}}';
select is(
  (select count(*) from public.study_questions where exam_name like 'ER SECURITY TEST%'),
  5::bigint,
  'a second admin session receives only its own authenticated admin context'
);
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","app_metadata":{"role":"Admin"},"user_metadata":{"role":"admin"}}';
select is(
  (select count(*) from public.study_questions where exam_name like 'ER SECURITY TEST%'),
  2::bigint,
  'non-canonical app_metadata role casing and user_metadata cannot grant admin visibility'
);
set local request.jwt.claims = '{"role":"authenticated","app_metadata":{"role":"admin"}}';
select throws_ok(
  $select public.review_radar_ai_tutor_claim(
      '00000000-0000-0000-0000-000000000001'::uuid,
      0,
      'insufficient_evidence',
      'Sem sessão autenticada não deve revisar afirmações.'
    )$,
  '42501',
  'Apenas administradores podem revisar afirmações do Professor IA.',
  'admin app_metadata without an authenticated subject cannot call the tutor review RPC'
);
reset role;

select * from finish();
rollback;

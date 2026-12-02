-- Human claim/evidence review authorization, decision semantics, aggregation and immutability.
-- Local Supabase database test only; fixture rows are rolled back.
begin;
select plan(25);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
 ('33333333-3333-3333-3333-333333333333','authenticated','authenticated','radar-claim-author@example.test','',now(),'{}'::jsonb,'{}'::jsonb,now(),now()),
 ('44444444-4444-4444-4444-444444444444','authenticated','authenticated','radar-claim-reviewer@example.test','',now(),'{}'::jsonb,'{}'::jsonb,now(),now());

insert into public.study_questions
  (discipline,topic,difficulty,board,exam_name,exam_year,prompt,options,explanation,source_url,rights_holder,license_status,published,origin,review_status,created_by)
values
  ('Português','Claim review','Fácil','Fixture','ER claim review fixture',2026,
   'Enunciado de fixture para revisão humana','["A","B"]'::jsonb,'Explicação de fixture',
   'https://example.com/claim-review','Fixture','public_domain',true,'manual','not_required',
   '33333333-3333-3333-3333-333333333333');

select has_table('public','radar_ai_tutor_candidates','candidate table exists');
select has_table('public','radar_ai_tutor_claim_review_events','append-only review event table exists');
select has_function('public','review_radar_ai_tutor_claim',array['uuid','integer','text','text'],'guarded claim review RPC exists');
select ok(not has_table_privilege('authenticated','public.radar_ai_tutor_candidates','SELECT'),'authenticated clients cannot read candidate table directly');
select ok(not has_table_privilege('authenticated','public.radar_ai_tutor_claim_review_events','INSERT'),'authenticated clients cannot insert review events directly');
select ok(
  not has_table_privilege('service_role','public.radar_ai_tutor_candidates','UPDATE')
  and not has_column_privilege('service_role','public.radar_ai_tutor_candidates','status','UPDATE')
  and not has_column_privilege('service_role','public.radar_ai_tutor_candidates','finalized_at','UPDATE')
  and not has_column_privilege('service_role','public.radar_ai_tutor_candidates','answer','UPDATE')
  and not has_column_privilege('service_role','public.radar_ai_tutor_candidates','source_snapshot','UPDATE')
  and not has_table_privilege('service_role','public.radar_ai_tutor_candidates','DELETE')
  and not has_table_privilege('service_role','public.radar_ai_tutor_candidates','TRUNCATE')
  and not has_table_privilege('service_role','public.radar_ai_tutor_claim_review_events','INSERT')
  and not has_table_privilege('service_role','public.radar_ai_tutor_claim_review_events','UPDATE')
  and not has_table_privilege('service_role','public.radar_ai_tutor_claim_review_events','DELETE')
  and has_function_privilege('service_role','public.invalidate_radar_ai_tutor_candidate(uuid)','EXECUTE')
  and not has_function_privilege('anon','public.invalidate_radar_ai_tutor_candidate(uuid)','EXECUTE')
  and not has_function_privilege('authenticated','public.invalidate_radar_ai_tutor_candidate(uuid)','EXECUTE'),
  'service_role cannot directly change lifecycle status and can only call the invalidation-only RPC'
);

set local role service_role;
insert into public.radar_ai_tutor_candidates
  (id,question_id,created_by,request_sha256,answer,source_snapshot,source_snapshot_sha256)
select '55555555-5555-5555-5555-555555555555'::uuid,id,'33333333-3333-3333-3333-333333333333'::uuid,repeat('b',64),
  '{"text":"Duas afirmações de fixture.","claims":[{"text":"A alternativa A está indicada.","evidence":[{"sourceId":"question:fixture","quote":"A alternativa A está indicada."}]},{"text":"O prazo é de 10 dias.","evidence":[{"sourceId":"question:fixture","quote":"O prazo é de 10 dias."}]}]}'::jsonb,
  '{"id":"question:fixture","title":"Fixture","url":"https://example.com/claim-review","text":"A alternativa A está indicada. O prazo é de 10 dias."}'::jsonb,
  repeat('a',64)
from public.study_questions where exam_name='ER claim review fixture';

insert into public.radar_ai_tutor_candidates
  (id,question_id,created_by,request_sha256,answer,source_snapshot,source_snapshot_sha256)
select '66666666-6666-6666-6666-666666666666'::uuid,id,'33333333-3333-3333-3333-333333333333'::uuid,repeat('c',64),
  '{"text":"Candidata para testar revisão substitutiva.","claims":[{"text":"A alternativa A está indicada.","evidence":[{"sourceId":"question:fixture","quote":"A alternativa A está indicada."}]},{"text":"O prazo é de 10 dias.","evidence":[{"sourceId":"question:fixture","quote":"O prazo é de 10 dias."}]}]}'::jsonb,
  '{"id":"question:fixture","title":"Fixture","url":"https://example.com/claim-review","text":"A alternativa A está indicada. O prazo é de 10 dias."}'::jsonb,
  repeat('c',64)
from public.study_questions where exam_name='ER claim review fixture';

insert into public.radar_ai_tutor_candidates
  (id,question_id,created_by,request_sha256,answer,source_snapshot,source_snapshot_sha256)
select '77777777-7777-7777-7777-777777777777'::uuid,id,'33333333-3333-3333-3333-333333333333'::uuid,repeat('d',64),
  '{"text":"Candidata sem evidência verificável.","claims":[{"text":"Afirmação sem citação.","evidence":[]}]}'::jsonb,
  '{"id":"question:fixture","title":"Fixture","url":"https://example.com/claim-review","text":"A alternativa A está indicada. O prazo é de 10 dias."}'::jsonb,
  repeat('d',64)
from public.study_questions where exam_name='ER claim review fixture';

insert into public.radar_ai_tutor_candidates
  (id,question_id,created_by,request_sha256,answer,source_snapshot,source_snapshot_sha256)
select '88888888-8888-8888-8888-888888888888'::uuid,id,'33333333-3333-3333-3333-333333333333'::uuid,repeat('e',64),
  '{"text":"Candidata que exige especialista.","claims":[{"text":"Afirmação que exige interpretação especializada.","evidence":[]}]}'::jsonb,
  '{"id":"question:fixture","title":"Fixture","url":"https://example.com/claim-review","text":"A alternativa A está indicada. O prazo é de 10 dias."}'::jsonb,
  repeat('e',64)
from public.study_questions where exam_name='ER claim review fixture';
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","app_metadata":{"role":"admin"}}';
set local request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select throws_ok(
  $$select public.review_radar_ai_tutor_claim('55555555-5555-5555-5555-555555555555',0,'supported','')$$,
  '42501',
  'O autor da resposta não pode revisar a própria resposta.',
  'candidate author cannot review their own answer'
);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated","app_metadata":{"role":"student"}}';
set local request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
select throws_ok(
  $$select public.review_radar_ai_tutor_claim('55555555-5555-5555-5555-555555555555',0,'supported','')$$,
  '42501',
  'Apenas administradores podem revisar afirmações do Professor IA.',
  'non-admin cannot review claims'
);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated","app_metadata":{"role":"admin"}}';
set local request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';

select throws_ok(
  $$select public.review_radar_ai_tutor_claim('77777777-7777-7777-7777-777777777777',0,'supported','')$$,
  '22023',
  'A evidência da afirmação não corresponde literalmente ao snapshot imutável.',
  'a claim without literal evidence cannot be marked supported'
);
select throws_ok(
  $$select public.review_radar_ai_tutor_claim('55555555-5555-5555-5555-555555555555',null,'supported','')$$,
  '22023',
  'Índice de afirmação inválido.',
  'null claim index is rejected as invalid input'
);
select is(
  (select public.review_radar_ai_tutor_claim(
    '77777777-7777-7777-7777-777777777777',0,'insufficient_evidence',
    'A candidata não apresenta citação verificável para esta afirmação.'
  )->>'status'),
  'insufficient_evidence',
  'reviewer can record insufficient evidence when a claim has no citation'
);
select is(
  (select public.review_radar_ai_tutor_claim(
    '88888888-8888-8888-8888-888888888888',0,'needs_specialist_review',
    'A afirmação exige análise normativa especializada antes de qualquer liberação.'
  )->>'status'),
  'specialist_review_required',
  'reviewer can escalate a claim with missing evidence to specialist review'
);

select is(
  (select public.review_radar_ai_tutor_claim('66666666-6666-6666-6666-666666666666',0,'supported','')->>'status'),
  'pending',
  'one supported claim does not approve a multi-claim answer'
);
select throws_ok(
  $$select public.review_radar_ai_tutor_claim('66666666-6666-6666-6666-666666666666',0,'contradicted','')$$,
  '22023',
  'Registre uma justificativa de pelo menos 20 caracteres para esta decisão.',
  'negative decision requires a rationale'
);
select is(
  (select public.review_radar_ai_tutor_claim(
    '66666666-6666-6666-6666-666666666666',0,'contradicted',
    'A citação literal não sustenta esta afirmação no contexto apresentado.'
  )->>'decision_version'),
  '2',
  'a changed decision appends a higher version instead of overwriting the prior event'
);
select is(
  (select public.review_radar_ai_tutor_claim('66666666-6666-6666-6666-666666666666',1,'supported','')->>'status'),
  'rejected',
  'a contradicted claim prevents aggregate approval even when every claim is reviewed'
);

select is(
  (select public.review_radar_ai_tutor_claim('55555555-5555-5555-5555-555555555555',0,'supported','')->>'status'),
  'pending',
  'one supported claim does not approve a multi-claim answer'
);
select is(
  (select public.review_radar_ai_tutor_claim('55555555-5555-5555-5555-555555555555',1,'supported','')->>'status'),
  'approved',
  'all claims explicitly supported yields approved aggregate state'
);
reset role;
set local role service_role;
select throws_ok(
  'update public.radar_ai_tutor_candidates
      set status = ''approved'', finalized_at = now()
    where id = ''88888888-8888-8888-8888-888888888888''',
  '42501',
  'permission denied for table radar_ai_tutor_candidates',
  'service_role cannot approve a candidate by directly changing lifecycle status'
);
set local request.jwt.claims = '{"role":"service_role"}';
select is(
  (select public.invalidate_radar_ai_tutor_candidate('55555555-5555-5555-5555-555555555555')),
  true,
  'service_role can invalidate a stale candidate only through the guarded RPC'
);

insert into public.radar_ai_tutor_candidates
  (id,question_id,created_by,request_sha256,answer,source_snapshot,source_snapshot_sha256)
select '99999999-9999-9999-9999-999999999999'::uuid,id,'33333333-3333-3333-3333-333333333333'::uuid,repeat('b',64),
  '{"text":"Nova candidata após atualização da fonte.","claims":[{"text":"A alternativa A está indicada.","evidence":[{"sourceId":"question:fixture","quote":"A alternativa A está indicada como correta."}]}]}'::jsonb,
  '{"id":"question:fixture","title":"Fixture atualizada","url":"https://example.com/claim-review","text":"A alternativa A está indicada como correta."}'::jsonb,
  repeat('f',64)
from public.study_questions where exam_name='ER claim review fixture';
reset role;

select is(
  (select status from public.radar_ai_tutor_candidates where id='55555555-5555-5555-5555-555555555555'),
  'invalidated',
  'stale candidate is retained as an immutable audit record with invalidated state'
);
select is(
  (select count(*) from public.radar_ai_tutor_candidates
    where created_by='33333333-3333-3333-3333-333333333333'
      and question_id=(select id from public.study_questions where exam_name='ER claim review fixture')
      and request_sha256=repeat('b',64) and status='pending'),
  1::bigint,
  'same request can create a fresh pending candidate after prior snapshot is invalidated'
);

select throws_ok(
  $$update public.radar_ai_tutor_claim_review_events set rationale='tampered'$$,
  '55000',
  'Eventos de revisão são append-only e não podem ser alterados ou excluídos.',
  'review events cannot be updated'
);
select throws_ok(
  $$delete from public.radar_ai_tutor_claim_review_events$$,
  '55000',
  'Eventos de revisão são append-only e não podem ser alterados ou excluídos.',
  'review events cannot be deleted'
);
select throws_ok(
  $$update public.radar_ai_tutor_candidates set source_snapshot='{}'::jsonb$$,
  '55000',
  'O conteúdo e a fonte do candidato são imutáveis; gere uma nova versão.',
  'candidate source snapshot cannot be mutated'
);

select * from finish();
rollback;

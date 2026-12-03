-- Server-issued answer attempts are bound to one user and one question.
-- All fixtures and attempt rows are rolled back at the end of the test.
begin;

select plan(20);

insert into auth.users
  (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('33333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated',
   'answer-attempt-fixture@example.test', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('44444444-4444-4444-8444-444444444444', 'authenticated', 'authenticated',
   'answer-attempt-other-user@example.test', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now());

insert into public.study_questions
  (discipline,topic,difficulty,board,exam_name,exam_year,prompt,options,explanation,
   source_url,rights_holder,license_status,license_proof_url,published,origin,review_status)
values
  ('Segurança','Tentativas de resposta','Fácil','Fixture','ER SERVER ATTEMPT fixture',2026,
   'Enunciado reservado ao teste de tentativa vinculada ao servidor.',
   '[{"id":"a","text":"Alternativa A"},{"id":"b","text":"Alternativa B"}]'::jsonb,
   'Explicação de fixture.',
   'https://example.com/official.pdf','Fixture','public_domain',null,true,'manual','not_required');

insert into public.study_question_answers (question_id,answer,explanation)
select id,'a','Explicação reservada após a tentativa.'
from public.study_questions where exam_name='ER SERVER ATTEMPT fixture';

create temporary table answer_attempt_fixture (
  question_id bigint primary key,
  attempt_id uuid not null
) on commit drop;
grant select, insert on answer_attempt_fixture to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated","app_metadata":{}}';
set local request.jwt.claim.sub = '33333333-3333-4333-8333-333333333333';

select ok(
  has_function_privilege('authenticated','public.begin_study_question_answer_attempts(bigint[])','EXECUTE')
  and has_function_privilege('authenticated','public.check_study_question_answer(bigint,text,uuid)','EXECUTE')
  and not has_function_privilege('anon','public.begin_study_question_answer_attempts(bigint[])','EXECUTE')
  and not has_function_privilege('anon','public.check_study_question_answer(bigint,text,uuid)','EXECUTE'),
  'only authenticated users can call the server-attempt RPCs'
);

select ok(
  (select relrowsecurity from pg_class where oid='public.study_question_answer_attempts'::regclass)
  and not has_table_privilege('authenticated','public.study_question_answer_attempts','SELECT')
  and not has_table_privilege('authenticated','public.study_question_answer_attempts','INSERT')
  and not has_table_privilege('anon','public.study_question_answer_attempts','SELECT'),
  'attempt ledger has RLS and no direct client privileges'
);

insert into answer_attempt_fixture (question_id,attempt_id)
select (item->>'question_id')::bigint,(item->>'attempt_id')::uuid
from pg_catalog.jsonb_array_elements(
  public.begin_study_question_answer_attempts(
    array[(select id from public.study_questions where exam_name='ER SERVER ATTEMPT fixture')]
  )->'attempts'
) item;

select is(
  (select count(*) from answer_attempt_fixture),
  1::bigint,
  'authenticated user receives one server-issued attempt for an eligible question'
);

select is(
  (
    public.begin_study_question_answer_attempts(
      array[(select question_id from answer_attempt_fixture)]
    )->'attempts'->0->>'attempt_id'
  ),
  (select attempt_id::text from answer_attempt_fixture),
  'repeated issuance reuses the same unconsumed token instead of creating parallel attempts'
);

select is(
  public.check_study_question_answer(
    (select question_id from answer_attempt_fixture),
    'a',
    (select attempt_id from answer_attempt_fixture)
  )->>'correct',
  'true',
  'the attempt can be checked once and returns correctness'
);

select is(
  public.check_study_question_answer(
    (select question_id from answer_attempt_fixture),
    'a',
    (select attempt_id from answer_attempt_fixture)
  )->>'replayed',
  'true',
  'retrying the same selection is idempotent after a network failure'
);

select throws_ok(
  $$select public.check_study_question_answer(
      (select question_id from answer_attempt_fixture),
      'b',
      (select attempt_id from answer_attempt_fixture)
    )$$,
  '55000',
  'Esta tentativa já foi consumida por outra alternativa.',
  'the same token cannot be used to probe a second alternative'
);

select throws_ok(
  $$select public.begin_study_question_answer_attempts(
      array[(select question_id from answer_attempt_fixture)]
    )$$,
  '55000',
  'Esta questão já teve uma tentativa recente. Aguarde cinco minutos antes de tentar novamente.',
  'a consumed question cannot receive a new token during the cooldown'
);

select throws_ok(
  $$select public.check_study_question_answer(
      (select question_id from answer_attempt_fixture),
      'a'
    )$$,
  '55000',
  'A correção exige uma tentativa emitida pelo servidor. Atualize o aplicativo.',
  'the legacy two-argument RPC fails closed without revealing correctness'
);

reset role;

select ok(
  (
    select expires_at - created_at >= interval '11 hours 59 minutes'
    from public.study_question_answer_attempts
    where id = (select attempt_id from answer_attempt_fixture)
  ),
  'server-issued attempts remain valid for at least twelve hours'
);

select ok(
  not has_function_privilege('anon','public.check_study_question_answer(bigint,text)','EXECUTE'),
  'anonymous users cannot execute the legacy answer endpoint'
);

select ok(
  not (select prosecdef from pg_proc where oid='public.check_study_question_answer(bigint,text)'::regprocedure),
  'the legacy compatibility endpoint runs as invoker and is not SECURITY DEFINER'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated","app_metadata":{}}';
set local request.jwt.claim.sub = '44444444-4444-4444-8444-444444444444';

select throws_ok(
  $$select public.check_study_question_answer(
      (select question_id from answer_attempt_fixture),
      'a',
      (select attempt_id from answer_attempt_fixture)
    )$$,
  '42501',
  'Tentativa inexistente, expirada ou vinculada a outra questão/conta.',
  'a different authenticated user cannot consume another user attempt'
);

reset role;

-- Expiry must not break a previously consumed attempt's idempotent retry, and
-- it must not let a recent consumed attempt bypass the five-minute cooldown.
update public.study_question_answer_attempts
   set created_at = now() - interval '13 hours',
       expires_at = now() - interval '1 hour'
 where id = (select attempt_id from answer_attempt_fixture);

set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated","app_metadata":{}}';
set local request.jwt.claim.sub = '33333333-3333-4333-8333-333333333333';

select is(
  public.check_study_question_answer(
    (select question_id from answer_attempt_fixture),
    'a',
    (select attempt_id from answer_attempt_fixture)
  )->>'replayed',
  'true',
  'a consumed attempt remains idempotent after its expiry'
);

select throws_ok(
  $$select public.begin_study_question_answer_attempts(
      array[(select question_id from answer_attempt_fixture)]
    )$$,
  '55000',
  'Esta questão já teve uma tentativa recente. Aguarde cinco minutos antes de tentar novamente.',
  'an expired but recently consumed attempt still enforces the cooldown'
);

select throws_ok(
  $$select public.check_study_question_answer(
      (select question_id from answer_attempt_fixture),
      'b',
      (select attempt_id from answer_attempt_fixture)
    )$$,
  '55000',
  'Esta tentativa já foi consumida por outra alternativa.',
  'expiry does not allow a consumed token to probe a different alternative'
);

reset role;
update public.study_question_answer_attempts
   set checked_at = now() - interval '6 minutes'
 where id = (select attempt_id from answer_attempt_fixture);

set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated","app_metadata":{}}';
set local request.jwt.claim.sub = '33333333-3333-4333-8333-333333333333';

select isnt(
  (
    public.begin_study_question_answer_attempts(
      array[(select question_id from answer_attempt_fixture)]
    )->'attempts'->0->>'attempt_id'
  ),
  (select attempt_id::text from answer_attempt_fixture),
  'a fresh token can be issued after the consumed-attempt cooldown'
);

reset role;
update answer_attempt_fixture
   set attempt_id = (
     select attempt.id
     from public.study_question_answer_attempts attempt
     where attempt.question_id = answer_attempt_fixture.question_id
       and attempt.checked_at is null
     order by attempt.created_at desc
     limit 1
   );

update public.study_question_answer_attempts
   set created_at = now() - interval '2 hours',
       expires_at = now() - interval '1 hour'
 where id = (select attempt_id from answer_attempt_fixture);

set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated","app_metadata":{}}';
set local request.jwt.claim.sub = '33333333-3333-4333-8333-333333333333';

select throws_ok(
  $$select public.check_study_question_answer(
      (select question_id from answer_attempt_fixture),
      'a',
      (select attempt_id from answer_attempt_fixture)
    )$$,
  'P0001',
  'Tentativa expirada sem uso. Inicie novamente a correção para renovar a tentativa.',
  'an expired unconsumed token is rejected with a recoverable error code'
);

select isnt(
  (
    public.begin_study_question_answer_attempts(
      array[(select question_id from answer_attempt_fixture)]
    )->'attempts'->0->>'attempt_id'
  ),
  (select attempt_id::text from answer_attempt_fixture),
  'a new token replaces an expired unconsumed token'
);

reset role;
update answer_attempt_fixture
   set attempt_id = (
     select attempt.id
     from public.study_question_answer_attempts attempt
     where attempt.question_id = answer_attempt_fixture.question_id
       and attempt.checked_at is null
       and attempt.expires_at > now()
     order by attempt.created_at desc
     limit 1
   );

set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated","app_metadata":{}}';
set local request.jwt.claim.sub = '33333333-3333-4333-8333-333333333333';

select is(
  public.check_study_question_answer(
    (select question_id from answer_attempt_fixture),
    'a',
    (select attempt_id from answer_attempt_fixture)
  )->>'correct',
  'true',
  'a renewed token can be consumed successfully'
);

reset role;

select * from finish();
rollback;

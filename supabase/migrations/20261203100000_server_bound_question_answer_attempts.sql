-- Bind answer checks to a server-issued, user-owned, single-use attempt.
-- The old two-argument RPC remains as a fail-closed compatibility endpoint.
create table if not exists public.study_question_answer_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  question_id bigint not null references public.study_questions(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '12 hours'),
  checked_at timestamptz,
  selected_answer text,
  is_correct boolean,
  explanation text,
  constraint study_question_answer_attempts_expiry_check
    check (expires_at > created_at),
  constraint study_question_answer_attempts_consumption_check
    check (
      (checked_at is null and selected_answer is null and is_correct is null and explanation is null)
      or
      (checked_at is not null and selected_answer is not null and is_correct is not null and explanation is not null)
    )
);

create index if not exists study_question_answer_attempts_user_question_created_idx
  on public.study_question_answer_attempts (user_id, question_id, created_at desc);

create index if not exists study_question_answer_attempts_expiry_idx
  on public.study_question_answer_attempts (expires_at)
  where checked_at is null;

alter table public.study_question_answer_attempts enable row level security;
revoke all on public.study_question_answer_attempts from public, anon, authenticated;
grant all on public.study_question_answer_attempts to service_role;

comment on table public.study_question_answer_attempts is
  'Server-issued, user-bound, expiring and single-use answer-check attempts. Client roles cannot read or mutate this ledger.';

-- A batch keeps simulator startup to one RPC for up to 80 database-backed questions.
-- Repeated calls reuse the same unconsumed token. A consumed attempt cannot be
-- replaced for five minutes, limiting rapid alternative probing per user/question.
create or replace function public.begin_study_question_answer_attempts(p_question_ids bigint[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_question_id bigint;
  v_existing_id uuid;
  v_existing_checked_at timestamptz;
  v_existing_expires_at timestamptz;
  v_attempt_id uuid;
  v_attempts jsonb := '[]'::jsonb;
  v_count integer;
  v_distinct_count integer;
begin
  if v_user_id is null then
    raise exception 'Sessão autenticada obrigatória.' using errcode = '42501';
  end if;

  if p_question_ids is null then
    raise exception 'Informe as questões da tentativa.' using errcode = '22023';
  end if;

  v_count := cardinality(p_question_ids);
  select count(distinct question_id)::integer
    into v_distinct_count
    from pg_catalog.unnest(p_question_ids) as requested(question_id);

  if v_count < 1 or v_count > 80
     or v_distinct_count <> v_count
     or exists (
       select 1
       from pg_catalog.unnest(p_question_ids) as requested(question_id)
       where question_id is null or question_id <= 0
     ) then
    raise exception 'A tentativa deve conter de 1 a 80 questões únicas e válidas.' using errcode = '22023';
  end if;

  foreach v_question_id in array p_question_ids loop
    if not exists (
      select 1
      from public.study_questions q
      join public.study_question_answers a on a.question_id = q.id
      where q.id = v_question_id
        and q.published = true
        and (
          (
            q.license_status in ('permission_granted','public_domain','cc_by','cc_by_sa')
            and (q.license_status = 'public_domain' or q.license_proof_url is not null)
          )
          or (
            q.license_status = 'original_content'
            and q.origin = 'ai_generated'
            and q.review_status in ('auto_approved','admin_approved')
          )
          or (
            q.license_status = 'official_publication'
            and q.origin = 'exam_import'
            and q.rights_basis = 'official_publication'
            and q.review_status in ('admin_approved','auto_approved')
          )
        )
    ) then
      raise exception 'Uma ou mais questões não estão publicadas, licenciadas ou possuem gabarito indisponível.' using errcode = '22023';
    end if;

    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(v_user_id::text || ':' || v_question_id::text, 0)
    );

    select attempt.id, attempt.checked_at, attempt.expires_at
      into v_existing_id, v_existing_checked_at, v_existing_expires_at
      from public.study_question_answer_attempts attempt
      where attempt.user_id = v_user_id
        and attempt.question_id = v_question_id
      order by attempt.created_at desc
      limit 1
      for update;

    if found and v_existing_checked_at is null and v_existing_expires_at > now() then
      -- Reuse any unconsumed, unexpired token; never issue parallel tokens.
      v_attempt_id := v_existing_id;
    else
      if found and v_existing_checked_at is not null
         and v_existing_checked_at > now() - interval '5 minutes' then
        raise exception 'Esta questão já teve uma tentativa recente. Aguarde cinco minutos antes de tentar novamente.'
          using errcode = '55000';
      end if;

      -- Retire any older unconsumed tokens left by a prior client/version before
      -- issuing a fresh token after cooldown.
      update public.study_question_answer_attempts
         set expires_at = now()
       where user_id = v_user_id
         and question_id = v_question_id
         and checked_at is null
         and expires_at > now();

      insert into public.study_question_answer_attempts (user_id, question_id)
      values (v_user_id, v_question_id)
      returning id into v_attempt_id;
    end if;

    v_attempts := v_attempts || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'question_id', v_question_id,
        'attempt_id', v_attempt_id
      )
    );
  end loop;

  return pg_catalog.jsonb_build_object('attempts', v_attempts);
end;
$function$;

-- The attempt-bound overload is the only endpoint that can disclose correctness.
create or replace function public.check_study_question_answer(
  p_question_id bigint,
  p_selected_answer text,
  p_attempt_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_attempt public.study_question_answer_attempts%rowtype;
  v_answer text;
  v_explanation text;
  v_selected text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_selected_answer, '')));
  v_correct boolean;
begin
  if v_user_id is null then
    raise exception 'Sessão autenticada obrigatória.' using errcode = '42501';
  end if;
  if p_attempt_id is null or v_selected = '' then
    raise exception 'Informe uma tentativa válida e uma alternativa.' using errcode = '22023';
  end if;

  select *
    into v_attempt
    from public.study_question_answer_attempts
    where id = p_attempt_id
      and user_id = v_user_id
      and question_id = p_question_id
    for update;

  if not found then
    raise exception 'Tentativa inexistente ou vinculada a outra questão/conta.'
      using errcode = '42501';
  end if;

  -- A consumed attempt may be replayed after expiry, but only for the exact
  -- same selection. This preserves idempotent retries after a lost response.
  if v_attempt.checked_at is not null then
    if v_attempt.selected_answer is distinct from v_selected then
      raise exception 'Esta tentativa já foi consumida por outra alternativa.'
        using errcode = '55000';
    end if;
    return pg_catalog.jsonb_build_object(
      'correct', v_attempt.is_correct,
      'explanation', v_attempt.explanation,
      'replayed', true
    );
  end if;

  if v_attempt.expires_at <= now() then
    raise exception 'Tentativa expirada sem uso. Inicie novamente a correção para renovar a tentativa.'
      using errcode = 'P0001';
  end if;

  select a.answer, coalesce(a.explanation, '')
    into v_answer, v_explanation
    from public.study_questions q
    join public.study_question_answers a on a.question_id = q.id
    where q.id = p_question_id
      and q.published = true
      and (
        (
          q.license_status in ('permission_granted','public_domain','cc_by','cc_by_sa')
          and (q.license_status = 'public_domain' or q.license_proof_url is not null)
        )
        or (
          q.license_status = 'original_content'
          and q.origin = 'ai_generated'
          and q.review_status in ('auto_approved','admin_approved')
        )
        or (
          q.license_status = 'official_publication'
          and q.origin = 'exam_import'
          and q.rights_basis = 'official_publication'
          and q.review_status in ('admin_approved','auto_approved')
        )
      )
      and exists (
        select 1
        from pg_catalog.jsonb_array_elements(q.options) option
        where pg_catalog.lower(coalesce(option->>'id', option #>> '{}')) = v_selected
      );

  if not found then
    raise exception 'Questão não elegível ou alternativa inexistente.' using errcode = '22023';
  end if;

  v_correct := pg_catalog.lower(v_answer) = v_selected;

  update public.study_question_answer_attempts
     set checked_at = now(),
         selected_answer = v_selected,
         is_correct = v_correct,
         explanation = v_explanation
   where id = p_attempt_id
     and user_id = v_user_id
     and checked_at is null;

  return pg_catalog.jsonb_build_object(
    'correct', v_correct,
    'explanation', v_explanation,
    'replayed', false
  );
end;
$function$;

-- Fail closed for older clients still calling the two-argument RPC. It checks
-- only eligibility metadata and never reads the answer table or returns a result.
create or replace function public.check_study_question_answer(
  p_question_id bigint,
  p_selected_answer text
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $function$
begin
  if auth.uid() is null then
    raise exception 'Sessão autenticada obrigatória.' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.study_questions q
    where q.id = p_question_id
      and q.published = true
      and (
        (
          q.license_status in ('permission_granted','public_domain','cc_by','cc_by_sa')
          and (q.license_status = 'public_domain' or q.license_proof_url is not null)
        )
        or (
          q.license_status = 'original_content'
          and q.origin = 'ai_generated'
          and q.review_status in ('auto_approved','admin_approved')
        )
        or (
          q.license_status = 'official_publication'
          and q.origin = 'exam_import'
          and q.rights_basis = 'official_publication'
          and q.review_status in ('admin_approved','auto_approved')
        )
      )
  ) then
    raise exception 'Questão não elegível para correção.' using errcode = '22023';
  end if;

  raise exception 'A correção exige uma tentativa emitida pelo servidor. Atualize o aplicativo.'
    using errcode = '55000';
end;
$function$;

revoke all on function public.begin_study_question_answer_attempts(bigint[]) from public, anon;
grant execute on function public.begin_study_question_answer_attempts(bigint[]) to authenticated;

revoke all on function public.check_study_question_answer(bigint, text, uuid) from public, anon;
grant execute on function public.check_study_question_answer(bigint, text, uuid) to authenticated;

revoke all on function public.check_study_question_answer(bigint, text) from public, anon;
grant execute on function public.check_study_question_answer(bigint, text) to authenticated;

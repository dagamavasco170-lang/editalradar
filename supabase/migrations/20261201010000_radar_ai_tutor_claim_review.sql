-- Durable, auditable human review for Radar AI claim/evidence pairs.
-- Candidates are written by the tutor Edge Function using service_role only.
-- Human decisions are appended through the guarded RPC; no client table access is granted.

create table if not exists public.radar_ai_tutor_candidates (
  id uuid primary key default gen_random_uuid(),
  question_id bigint not null references public.study_questions(id) on delete restrict,
  created_by uuid not null references auth.users(id) on delete restrict,
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  answer jsonb not null check (jsonb_typeof(answer) = 'object'),
  source_snapshot jsonb not null check (jsonb_typeof(source_snapshot) = 'object'),
  source_snapshot_sha256 text not null check (source_snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  validator_assessment text not null default 'literal-match-only; semantic-entailment-not-evaluated'
    check (validator_assessment = 'literal-match-only; semantic-entailment-not-evaluated'),
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','insufficient_evidence','specialist_review_required')),
  created_at timestamptz not null default now(),
  finalized_at timestamptz,
  constraint radar_ai_tutor_candidates_claims_check
    check (
      case when jsonb_typeof(answer->'claims') = 'array'
        then jsonb_array_length(answer->'claims') between 1 and 40
        else false
      end
    ),
  constraint radar_ai_tutor_candidates_source_text_check
    check (char_length(coalesce(source_snapshot->>'text','')) between 1 and 12000)
);

create index if not exists radar_ai_tutor_candidates_review_queue_idx
  on public.radar_ai_tutor_candidates(created_at asc)
  where status = 'pending';

create index if not exists radar_ai_tutor_candidates_request_lookup_idx
  on public.radar_ai_tutor_candidates(created_by, question_id, request_sha256, created_at desc);

create unique index if not exists radar_ai_tutor_candidates_one_pending_request_uidx
  on public.radar_ai_tutor_candidates(created_by, question_id, request_sha256)
  where status = 'pending';

create table if not exists public.radar_ai_tutor_claim_review_events (
  id bigint generated always as identity primary key,
  candidate_id uuid not null references public.radar_ai_tutor_candidates(id) on delete restrict,
  claim_index integer not null check (claim_index between 0 and 39),
  decision text not null check (decision in ('supported','contradicted','insufficient_evidence','needs_specialist_review')),
  rationale text not null default '',
  reviewer_id uuid not null references auth.users(id) on delete restrict,
  reviewed_at timestamptz not null default now(),
  decision_version integer not null check (decision_version > 0),
  unique (candidate_id, claim_index, decision_version)
);

create index if not exists radar_ai_tutor_claim_review_latest_idx
  on public.radar_ai_tutor_claim_review_events(candidate_id, claim_index, decision_version desc);

alter table public.radar_ai_tutor_candidates enable row level security;
alter table public.radar_ai_tutor_claim_review_events enable row level security;

revoke all on public.radar_ai_tutor_candidates from anon, authenticated;
revoke all on public.radar_ai_tutor_claim_review_events from anon, authenticated;
grant select, insert on public.radar_ai_tutor_candidates to service_role;
grant select on public.radar_ai_tutor_claim_review_events to service_role;


-- Protect the source and candidate payload from mutation after generation.
create or replace function public.prevent_radar_ai_tutor_candidate_source_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.question_id is distinct from old.question_id
     or new.created_by is distinct from old.created_by
     or new.request_sha256 is distinct from old.request_sha256
     or new.answer is distinct from old.answer
     or new.source_snapshot is distinct from old.source_snapshot
     or new.source_snapshot_sha256 is distinct from old.source_snapshot_sha256
     or new.validator_assessment is distinct from old.validator_assessment
     or new.created_at is distinct from old.created_at then
    raise exception 'O conteúdo e a fonte do candidato são imutáveis; gere uma nova versão.'
      using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger radar_ai_tutor_candidate_source_immutable
before update on public.radar_ai_tutor_candidates
for each row execute function public.prevent_radar_ai_tutor_candidate_source_mutation();

create or replace function public.prevent_radar_ai_tutor_review_event_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Eventos de revisão são append-only e não podem ser alterados ou excluídos.'
    using errcode = '55000';
end;
$$;

create trigger radar_ai_tutor_review_events_append_only
before update or delete on public.radar_ai_tutor_claim_review_events
for each row execute function public.prevent_radar_ai_tutor_review_event_mutation();

create or replace function public.review_radar_ai_tutor_claim(
  p_candidate_id uuid,
  p_claim_index integer,
  p_decision text,
  p_rationale text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_candidate public.radar_ai_tutor_candidates%rowtype;
  v_claim jsonb;
  v_source_text text;
  v_claim_count integer;
  v_version integer;
  v_reviewed_count integer;
  v_status text;
  v_rationale text := btrim(coalesce(p_rationale, ''));
begin
  if auth.uid() is null
     or coalesce(auth.jwt()->'app_metadata'->>'role','') <> 'admin' then
    raise exception 'Apenas administradores podem revisar afirmações do Professor IA.'
      using errcode = '42501';
  end if;

  if p_decision not in ('supported','contradicted','insufficient_evidence','needs_specialist_review') then
    raise exception 'Decisão de revisão inválida.' using errcode = '22023';
  end if;
  if p_decision <> 'supported' and char_length(v_rationale) < 20 then
    raise exception 'Registre uma justificativa de pelo menos 20 caracteres para esta decisão.'
      using errcode = '22023';
  end if;
  if char_length(v_rationale) > 2000 then
    raise exception 'A justificativa excede 2.000 caracteres.' using errcode = '22023';
  end if;

  select * into v_candidate
    from public.radar_ai_tutor_candidates
   where id = p_candidate_id
   for update;

  if not found then
    raise exception 'Candidato de revisão não encontrado.' using errcode = 'P0002';
  end if;
  if v_candidate.created_by = auth.uid() then
    raise exception 'O autor da resposta não pode revisar a própria resposta.'
      using errcode = '42501';
  end if;
  if v_candidate.status <> 'pending' then
    raise exception 'Este candidato já foi finalizado e não aceita novas decisões.'
      using errcode = '55000';
  end if;

  v_claim_count := jsonb_array_length(v_candidate.answer->'claims');
  if p_claim_index < 0 or p_claim_index >= v_claim_count then
    raise exception 'Índice de afirmação inválido.' using errcode = '22023';
  end if;

  v_claim := v_candidate.answer->'claims'->p_claim_index;
  v_source_text := v_candidate.source_snapshot->>'text';
  if case when jsonb_typeof(v_claim->'evidence') = 'array'
       then jsonb_array_length(v_claim->'evidence') = 0
         or exists (
       select 1
         from jsonb_array_elements(v_claim->'evidence') evidence
        where coalesce(evidence->>'sourceId','') <> coalesce(v_candidate.source_snapshot->>'id','')
           or char_length(coalesce(evidence->>'quote','')) < 8
           or position(evidence->>'quote' in v_source_text) = 0
         )
       else true
     end then
    raise exception 'A evidência da afirmação não corresponde literalmente ao snapshot imutável.'
      using errcode = '22023';
  end if;

  select coalesce(max(decision_version),0) + 1 into v_version
    from public.radar_ai_tutor_claim_review_events
   where candidate_id = p_candidate_id and claim_index = p_claim_index;

  insert into public.radar_ai_tutor_claim_review_events
    (candidate_id, claim_index, decision, rationale, reviewer_id, decision_version)
  values
    (p_candidate_id, p_claim_index, p_decision, v_rationale, auth.uid(), v_version);

  select count(distinct claim_index) into v_reviewed_count
    from (
      select distinct on (claim_index) claim_index, decision
        from public.radar_ai_tutor_claim_review_events
       where candidate_id = p_candidate_id
       order by claim_index, decision_version desc
    ) latest;

  if v_reviewed_count < v_claim_count then
    v_status := 'pending';
  else
    select case
      when bool_or(decision = 'contradicted') then 'rejected'
      when bool_or(decision = 'needs_specialist_review') then 'specialist_review_required'
      when bool_or(decision = 'insufficient_evidence') then 'insufficient_evidence'
      when bool_and(decision = 'supported') then 'approved'
      else 'pending'
    end into v_status
    from (
      select distinct on (claim_index) claim_index, decision
        from public.radar_ai_tutor_claim_review_events
       where candidate_id = p_candidate_id
       order by claim_index, decision_version desc
    ) latest;
  end if;

  update public.radar_ai_tutor_candidates
     set status = v_status,
         finalized_at = case when v_status = 'pending' then null else now() end
   where id = p_candidate_id;

  return jsonb_build_object(
    'candidate_id', p_candidate_id,
    'claim_index', p_claim_index,
    'decision', p_decision,
    'decision_version', v_version,
    'reviewed_count', v_reviewed_count,
    'claim_count', v_claim_count,
    'status', v_status
  );
end;
$$;

revoke all on function public.review_radar_ai_tutor_claim(uuid, integer, text, text) from public, anon;
grant execute on function public.review_radar_ai_tutor_claim(uuid, integer, text, text) to authenticated;

comment on table public.radar_ai_tutor_candidates is
  'Immutable tutor answer and source snapshot awaiting per-claim human evidence review; not a student-facing approval signal.';
comment on table public.radar_ai_tutor_claim_review_events is
  'Append-only per-claim human review decisions. New decisions create a higher decision_version; rows are never updated or deleted.';
),
  answer jsonb not null check (jsonb_typeof(answer) = 'object'),
  source_snapshot jsonb not null check (jsonb_typeof(source_snapshot) = 'object'),
  source_snapshot_sha256 text not null check (source_snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  validator_assessment text not null default 'literal-match-only; semantic-entailment-not-evaluated'
    check (validator_assessment = 'literal-match-only; semantic-entailment-not-evaluated'),
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','insufficient_evidence','specialist_review_required')),
  created_at timestamptz not null default now(),
  finalized_at timestamptz,
  constraint radar_ai_tutor_candidates_claims_check
    check (
      case when jsonb_typeof(answer->'claims') = 'array'
        then jsonb_array_length(answer->'claims') between 1 and 40
        else false
      end
    ),
  constraint radar_ai_tutor_candidates_source_text_check
    check (char_length(coalesce(source_snapshot->>'text','')) between 1 and 12000)
);

create index if not exists radar_ai_tutor_candidates_review_queue_idx
  on public.radar_ai_tutor_candidates(created_at asc)
  where status = 'pending';

create table if not exists public.radar_ai_tutor_claim_review_events (
  id bigint generated always as identity primary key,
  candidate_id uuid not null references public.radar_ai_tutor_candidates(id) on delete restrict,
  claim_index integer not null check (claim_index between 0 and 39),
  decision text not null check (decision in ('supported','contradicted','insufficient_evidence','needs_specialist_review')),
  rationale text not null default '',
  reviewer_id uuid not null references auth.users(id) on delete restrict,
  reviewed_at timestamptz not null default now(),
  decision_version integer not null check (decision_version > 0),
  unique (candidate_id, claim_index, decision_version)
);

create index if not exists radar_ai_tutor_claim_review_latest_idx
  on public.radar_ai_tutor_claim_review_events(candidate_id, claim_index, decision_version desc);

alter table public.radar_ai_tutor_candidates enable row level security;
alter table public.radar_ai_tutor_claim_review_events enable row level security;

revoke all on public.radar_ai_tutor_candidates from anon, authenticated;
revoke all on public.radar_ai_tutor_claim_review_events from anon, authenticated;
grant select, insert, update on public.radar_ai_tutor_candidates to service_role;
grant select, insert on public.radar_ai_tutor_claim_review_events to service_role;
grant usage, select on sequence public.radar_ai_tutor_claim_review_events_id_seq to service_role;


-- Protect the source and candidate payload from mutation after generation.
create or replace function public.prevent_radar_ai_tutor_candidate_source_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.question_id is distinct from old.question_id
     or new.created_by is distinct from old.created_by
     or new.answer is distinct from old.answer
     or new.source_snapshot is distinct from old.source_snapshot
     or new.source_snapshot_sha256 is distinct from old.source_snapshot_sha256
     or new.validator_assessment is distinct from old.validator_assessment
     or new.created_at is distinct from old.created_at then
    raise exception 'O conteúdo e a fonte do candidato são imutáveis; gere uma nova versão.'
      using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger radar_ai_tutor_candidate_source_immutable
before update on public.radar_ai_tutor_candidates
for each row execute function public.prevent_radar_ai_tutor_candidate_source_mutation();

create or replace function public.prevent_radar_ai_tutor_review_event_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Eventos de revisão são append-only e não podem ser alterados ou excluídos.'
    using errcode = '55000';
end;
$$;

create trigger radar_ai_tutor_review_events_append_only
before update or delete on public.radar_ai_tutor_claim_review_events
for each row execute function public.prevent_radar_ai_tutor_review_event_mutation();

create or replace function public.review_radar_ai_tutor_claim(
  p_candidate_id uuid,
  p_claim_index integer,
  p_decision text,
  p_rationale text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_candidate public.radar_ai_tutor_candidates%rowtype;
  v_claim jsonb;
  v_source_text text;
  v_claim_count integer;
  v_version integer;
  v_reviewed_count integer;
  v_status text;
  v_rationale text := btrim(coalesce(p_rationale, ''));
begin
  if auth.uid() is null
     or coalesce(auth.jwt()->'app_metadata'->>'role','') <> 'admin' then
    raise exception 'Apenas administradores podem revisar afirmações do Professor IA.'
      using errcode = '42501';
  end if;

  if p_decision not in ('supported','contradicted','insufficient_evidence','needs_specialist_review') then
    raise exception 'Decisão de revisão inválida.' using errcode = '22023';
  end if;
  if p_decision <> 'supported' and char_length(v_rationale) < 20 then
    raise exception 'Registre uma justificativa de pelo menos 20 caracteres para esta decisão.'
      using errcode = '22023';
  end if;
  if char_length(v_rationale) > 2000 then
    raise exception 'A justificativa excede 2.000 caracteres.' using errcode = '22023';
  end if;

  select * into v_candidate
    from public.radar_ai_tutor_candidates
   where id = p_candidate_id
   for update;

  if not found then
    raise exception 'Candidato de revisão não encontrado.' using errcode = 'P0002';
  end if;
  if v_candidate.created_by = auth.uid() then
    raise exception 'O autor da resposta não pode revisar a própria resposta.'
      using errcode = '42501';
  end if;
  if v_candidate.status <> 'pending' then
    raise exception 'Este candidato já foi finalizado e não aceita novas decisões.'
      using errcode = '55000';
  end if;

  v_claim_count := jsonb_array_length(v_candidate.answer->'claims');
  if p_claim_index < 0 or p_claim_index >= v_claim_count then
    raise exception 'Índice de afirmação inválido.' using errcode = '22023';
  end if;

  v_claim := v_candidate.answer->'claims'->p_claim_index;
  v_source_text := v_candidate.source_snapshot->>'text';
  if case when jsonb_typeof(v_claim->'evidence') = 'array'
       then jsonb_array_length(v_claim->'evidence') = 0
         or exists (
       select 1
         from jsonb_array_elements(v_claim->'evidence') evidence
        where coalesce(evidence->>'sourceId','') <> coalesce(v_candidate.source_snapshot->>'id','')
           or char_length(coalesce(evidence->>'quote','')) < 8
           or position(evidence->>'quote' in v_source_text) = 0
         )
       else true
     end then
    raise exception 'A evidência da afirmação não corresponde literalmente ao snapshot imutável.'
      using errcode = '22023';
  end if;

  select coalesce(max(decision_version),0) + 1 into v_version
    from public.radar_ai_tutor_claim_review_events
   where candidate_id = p_candidate_id and claim_index = p_claim_index;

  insert into public.radar_ai_tutor_claim_review_events
    (candidate_id, claim_index, decision, rationale, reviewer_id, decision_version)
  values
    (p_candidate_id, p_claim_index, p_decision, v_rationale, auth.uid(), v_version);

  select count(distinct claim_index) into v_reviewed_count
    from (
      select distinct on (claim_index) claim_index, decision
        from public.radar_ai_tutor_claim_review_events
       where candidate_id = p_candidate_id
       order by claim_index, decision_version desc
    ) latest;

  if v_reviewed_count < v_claim_count then
    v_status := 'pending';
  else
    select case
      when bool_or(decision = 'contradicted') then 'rejected'
      when bool_or(decision = 'needs_specialist_review') then 'specialist_review_required'
      when bool_or(decision = 'insufficient_evidence') then 'insufficient_evidence'
      when bool_and(decision = 'supported') then 'approved'
      else 'pending'
    end into v_status
    from (
      select distinct on (claim_index) claim_index, decision
        from public.radar_ai_tutor_claim_review_events
       where candidate_id = p_candidate_id
       order by claim_index, decision_version desc
    ) latest;
  end if;

  update public.radar_ai_tutor_candidates
     set status = v_status,
         finalized_at = case when v_status = 'pending' then null else now() end
   where id = p_candidate_id;

  return jsonb_build_object(
    'candidate_id', p_candidate_id,
    'claim_index', p_claim_index,
    'decision', p_decision,
    'decision_version', v_version,
    'reviewed_count', v_reviewed_count,
    'claim_count', v_claim_count,
    'status', v_status
  );
end;
$$;

revoke all on function public.review_radar_ai_tutor_claim(uuid, integer, text, text) from public, anon;
grant execute on function public.review_radar_ai_tutor_claim(uuid, integer, text, text) to authenticated;

comment on table public.radar_ai_tutor_candidates is
  'Immutable tutor answer and source snapshot awaiting per-claim human evidence review; not a student-facing approval signal.';
comment on table public.radar_ai_tutor_claim_review_events is
  'Append-only per-claim human review decisions. New decisions create a higher decision_version; rows are never updated or deleted.';
),
  answer jsonb not null check (jsonb_typeof(answer) = 'object'),
  source_snapshot jsonb not null check (jsonb_typeof(source_snapshot) = 'object'),
  source_snapshot_sha256 text not null check (source_snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  validator_assessment text not null default 'literal-match-only; semantic-entailment-not-evaluated'
    check (validator_assessment = 'literal-match-only; semantic-entailment-not-evaluated'),
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','insufficient_evidence','specialist_review_required')),
  created_at timestamptz not null default now(),
  finalized_at timestamptz,
  constraint radar_ai_tutor_candidates_claims_check
    check (
      case when jsonb_typeof(answer->'claims') = 'array'
        then jsonb_array_length(answer->'claims') between 1 and 40
        else false
      end
    ),
  constraint radar_ai_tutor_candidates_source_text_check
    check (char_length(coalesce(source_snapshot->>'text','')) between 1 and 12000)
);

create index if not exists radar_ai_tutor_candidates_review_queue_idx
  on public.radar_ai_tutor_candidates(created_at asc)
  where status = 'pending';

create index if not exists radar_ai_tutor_candidates_request_lookup_idx
  on public.radar_ai_tutor_candidates(created_by, question_id, request_sha256, created_at desc);

create unique index if not exists radar_ai_tutor_candidates_one_pending_request_uidx
  on public.radar_ai_tutor_candidates(created_by, question_id, request_sha256)
  where status = 'pending';

create table if not exists public.radar_ai_tutor_claim_review_events (
  id bigint generated always as identity primary key,
  candidate_id uuid not null references public.radar_ai_tutor_candidates(id) on delete restrict,
  claim_index integer not null check (claim_index between 0 and 39),
  decision text not null check (decision in ('supported','contradicted','insufficient_evidence','needs_specialist_review')),
  rationale text not null default '',
  reviewer_id uuid not null references auth.users(id) on delete restrict,
  reviewed_at timestamptz not null default now(),
  decision_version integer not null check (decision_version > 0),
  unique (candidate_id, claim_index, decision_version)
);

create index if not exists radar_ai_tutor_claim_review_latest_idx
  on public.radar_ai_tutor_claim_review_events(candidate_id, claim_index, decision_version desc);

alter table public.radar_ai_tutor_candidates enable row level security;
alter table public.radar_ai_tutor_claim_review_events enable row level security;

revoke all on public.radar_ai_tutor_candidates from anon, authenticated;
revoke all on public.radar_ai_tutor_claim_review_events from anon, authenticated;
grant select, insert on public.radar_ai_tutor_candidates to service_role;
grant select on public.radar_ai_tutor_claim_review_events to service_role;


-- Protect the source and candidate payload from mutation after generation.
create or replace function public.prevent_radar_ai_tutor_candidate_source_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.question_id is distinct from old.question_id
     or new.created_by is distinct from old.created_by
     or new.request_sha256 is distinct from old.request_sha256
     or new.answer is distinct from old.answer
     or new.source_snapshot is distinct from old.source_snapshot
     or new.source_snapshot_sha256 is distinct from old.source_snapshot_sha256
     or new.validator_assessment is distinct from old.validator_assessment
     or new.created_at is distinct from old.created_at then
    raise exception 'O conteúdo e a fonte do candidato são imutáveis; gere uma nova versão.'
      using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger radar_ai_tutor_candidate_source_immutable
before update on public.radar_ai_tutor_candidates
for each row execute function public.prevent_radar_ai_tutor_candidate_source_mutation();

create or replace function public.prevent_radar_ai_tutor_review_event_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Eventos de revisão são append-only e não podem ser alterados ou excluídos.'
    using errcode = '55000';
end;
$$;

create trigger radar_ai_tutor_review_events_append_only
before update or delete on public.radar_ai_tutor_claim_review_events
for each row execute function public.prevent_radar_ai_tutor_review_event_mutation();

create or replace function public.review_radar_ai_tutor_claim(
  p_candidate_id uuid,
  p_claim_index integer,
  p_decision text,
  p_rationale text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_candidate public.radar_ai_tutor_candidates%rowtype;
  v_claim jsonb;
  v_source_text text;
  v_claim_count integer;
  v_version integer;
  v_reviewed_count integer;
  v_status text;
  v_rationale text := btrim(coalesce(p_rationale, ''));
begin
  if auth.uid() is null
     or coalesce(auth.jwt()->'app_metadata'->>'role','') <> 'admin' then
    raise exception 'Apenas administradores podem revisar afirmações do Professor IA.'
      using errcode = '42501';
  end if;

  if p_decision not in ('supported','contradicted','insufficient_evidence','needs_specialist_review') then
    raise exception 'Decisão de revisão inválida.' using errcode = '22023';
  end if;
  if p_decision <> 'supported' and char_length(v_rationale) < 20 then
    raise exception 'Registre uma justificativa de pelo menos 20 caracteres para esta decisão.'
      using errcode = '22023';
  end if;
  if char_length(v_rationale) > 2000 then
    raise exception 'A justificativa excede 2.000 caracteres.' using errcode = '22023';
  end if;

  select * into v_candidate
    from public.radar_ai_tutor_candidates
   where id = p_candidate_id
   for update;

  if not found then
    raise exception 'Candidato de revisão não encontrado.' using errcode = 'P0002';
  end if;
  if v_candidate.created_by = auth.uid() then
    raise exception 'O autor da resposta não pode revisar a própria resposta.'
      using errcode = '42501';
  end if;
  if v_candidate.status <> 'pending' then
    raise exception 'Este candidato já foi finalizado e não aceita novas decisões.'
      using errcode = '55000';
  end if;

  v_claim_count := jsonb_array_length(v_candidate.answer->'claims');
  if p_claim_index < 0 or p_claim_index >= v_claim_count then
    raise exception 'Índice de afirmação inválido.' using errcode = '22023';
  end if;

  v_claim := v_candidate.answer->'claims'->p_claim_index;
  v_source_text := v_candidate.source_snapshot->>'text';
  if case when jsonb_typeof(v_claim->'evidence') = 'array'
       then jsonb_array_length(v_claim->'evidence') = 0
         or exists (
       select 1
         from jsonb_array_elements(v_claim->'evidence') evidence
        where coalesce(evidence->>'sourceId','') <> coalesce(v_candidate.source_snapshot->>'id','')
           or char_length(coalesce(evidence->>'quote','')) < 8
           or position(evidence->>'quote' in v_source_text) = 0
         )
       else true
     end then
    raise exception 'A evidência da afirmação não corresponde literalmente ao snapshot imutável.'
      using errcode = '22023';
  end if;

  select coalesce(max(decision_version),0) + 1 into v_version
    from public.radar_ai_tutor_claim_review_events
   where candidate_id = p_candidate_id and claim_index = p_claim_index;

  insert into public.radar_ai_tutor_claim_review_events
    (candidate_id, claim_index, decision, rationale, reviewer_id, decision_version)
  values
    (p_candidate_id, p_claim_index, p_decision, v_rationale, auth.uid(), v_version);

  select count(distinct claim_index) into v_reviewed_count
    from (
      select distinct on (claim_index) claim_index, decision
        from public.radar_ai_tutor_claim_review_events
       where candidate_id = p_candidate_id
       order by claim_index, decision_version desc
    ) latest;

  if v_reviewed_count < v_claim_count then
    v_status := 'pending';
  else
    select case
      when bool_or(decision = 'contradicted') then 'rejected'
      when bool_or(decision = 'needs_specialist_review') then 'specialist_review_required'
      when bool_or(decision = 'insufficient_evidence') then 'insufficient_evidence'
      when bool_and(decision = 'supported') then 'approved'
      else 'pending'
    end into v_status
    from (
      select distinct on (claim_index) claim_index, decision
        from public.radar_ai_tutor_claim_review_events
       where candidate_id = p_candidate_id
       order by claim_index, decision_version desc
    ) latest;
  end if;

  update public.radar_ai_tutor_candidates
     set status = v_status,
         finalized_at = case when v_status = 'pending' then null else now() end
   where id = p_candidate_id;

  return jsonb_build_object(
    'candidate_id', p_candidate_id,
    'claim_index', p_claim_index,
    'decision', p_decision,
    'decision_version', v_version,
    'reviewed_count', v_reviewed_count,
    'claim_count', v_claim_count,
    'status', v_status
  );
end;
$$;

revoke all on function public.review_radar_ai_tutor_claim(uuid, integer, text, text) from public, anon;
grant execute on function public.review_radar_ai_tutor_claim(uuid, integer, text, text) to authenticated;

comment on table public.radar_ai_tutor_candidates is
  'Immutable tutor answer and source snapshot awaiting per-claim human evidence review; not a student-facing approval signal.';
comment on table public.radar_ai_tutor_claim_review_events is
  'Append-only per-claim human review decisions. New decisions create a higher decision_version; rows are never updated or deleted.';
),
  answer jsonb not null check (jsonb_typeof(answer) = 'object'),
  source_snapshot jsonb not null check (jsonb_typeof(source_snapshot) = 'object'),
  source_snapshot_sha256 text not null check (source_snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  validator_assessment text not null default 'literal-match-only; semantic-entailment-not-evaluated'
    check (validator_assessment = 'literal-match-only; semantic-entailment-not-evaluated'),
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','insufficient_evidence','specialist_review_required')),
  created_at timestamptz not null default now(),
  finalized_at timestamptz,
  constraint radar_ai_tutor_candidates_claims_check
    check (
      case when jsonb_typeof(answer->'claims') = 'array'
        then jsonb_array_length(answer->'claims') between 1 and 40
        else false
      end
    ),
  constraint radar_ai_tutor_candidates_source_text_check
    check (char_length(coalesce(source_snapshot->>'text','')) between 1 and 12000)
);

create index if not exists radar_ai_tutor_candidates_review_queue_idx
  on public.radar_ai_tutor_candidates(created_at asc)
  where status = 'pending';

create table if not exists public.radar_ai_tutor_claim_review_events (
  id bigint generated always as identity primary key,
  candidate_id uuid not null references public.radar_ai_tutor_candidates(id) on delete restrict,
  claim_index integer not null check (claim_index between 0 and 39),
  decision text not null check (decision in ('supported','contradicted','insufficient_evidence','needs_specialist_review')),
  rationale text not null default '',
  reviewer_id uuid not null references auth.users(id) on delete restrict,
  reviewed_at timestamptz not null default now(),
  decision_version integer not null check (decision_version > 0),
  unique (candidate_id, claim_index, decision_version)
);

create index if not exists radar_ai_tutor_claim_review_latest_idx
  on public.radar_ai_tutor_claim_review_events(candidate_id, claim_index, decision_version desc);

alter table public.radar_ai_tutor_candidates enable row level security;
alter table public.radar_ai_tutor_claim_review_events enable row level security;

revoke all on public.radar_ai_tutor_candidates from anon, authenticated;
revoke all on public.radar_ai_tutor_claim_review_events from anon, authenticated;
grant select, insert, update on public.radar_ai_tutor_candidates to service_role;
grant select, insert on public.radar_ai_tutor_claim_review_events to service_role;
grant usage, select on sequence public.radar_ai_tutor_claim_review_events_id_seq to service_role;


-- Protect the source and candidate payload from mutation after generation.
create or replace function public.prevent_radar_ai_tutor_candidate_source_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.question_id is distinct from old.question_id
     or new.created_by is distinct from old.created_by
     or new.answer is distinct from old.answer
     or new.source_snapshot is distinct from old.source_snapshot
     or new.source_snapshot_sha256 is distinct from old.source_snapshot_sha256
     or new.validator_assessment is distinct from old.validator_assessment
     or new.created_at is distinct from old.created_at then
    raise exception 'O conteúdo e a fonte do candidato são imutáveis; gere uma nova versão.'
      using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger radar_ai_tutor_candidate_source_immutable
before update on public.radar_ai_tutor_candidates
for each row execute function public.prevent_radar_ai_tutor_candidate_source_mutation();

create or replace function public.prevent_radar_ai_tutor_review_event_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Eventos de revisão são append-only e não podem ser alterados ou excluídos.'
    using errcode = '55000';
end;
$$;

create trigger radar_ai_tutor_review_events_append_only
before update or delete on public.radar_ai_tutor_claim_review_events
for each row execute function public.prevent_radar_ai_tutor_review_event_mutation();

create or replace function public.review_radar_ai_tutor_claim(
  p_candidate_id uuid,
  p_claim_index integer,
  p_decision text,
  p_rationale text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_candidate public.radar_ai_tutor_candidates%rowtype;
  v_claim jsonb;
  v_source_text text;
  v_claim_count integer;
  v_version integer;
  v_reviewed_count integer;
  v_status text;
  v_rationale text := btrim(coalesce(p_rationale, ''));
begin
  if auth.uid() is null
     or coalesce(auth.jwt()->'app_metadata'->>'role','') <> 'admin' then
    raise exception 'Apenas administradores podem revisar afirmações do Professor IA.'
      using errcode = '42501';
  end if;

  if p_decision not in ('supported','contradicted','insufficient_evidence','needs_specialist_review') then
    raise exception 'Decisão de revisão inválida.' using errcode = '22023';
  end if;
  if p_decision <> 'supported' and char_length(v_rationale) < 20 then
    raise exception 'Registre uma justificativa de pelo menos 20 caracteres para esta decisão.'
      using errcode = '22023';
  end if;
  if char_length(v_rationale) > 2000 then
    raise exception 'A justificativa excede 2.000 caracteres.' using errcode = '22023';
  end if;

  select * into v_candidate
    from public.radar_ai_tutor_candidates
   where id = p_candidate_id
   for update;

  if not found then
    raise exception 'Candidato de revisão não encontrado.' using errcode = 'P0002';
  end if;
  if v_candidate.created_by = auth.uid() then
    raise exception 'O autor da resposta não pode revisar a própria resposta.'
      using errcode = '42501';
  end if;
  if v_candidate.status <> 'pending' then
    raise exception 'Este candidato já foi finalizado e não aceita novas decisões.'
      using errcode = '55000';
  end if;

  v_claim_count := jsonb_array_length(v_candidate.answer->'claims');
  if p_claim_index < 0 or p_claim_index >= v_claim_count then
    raise exception 'Índice de afirmação inválido.' using errcode = '22023';
  end if;

  v_claim := v_candidate.answer->'claims'->p_claim_index;
  v_source_text := v_candidate.source_snapshot->>'text';
  if case when jsonb_typeof(v_claim->'evidence') = 'array'
       then jsonb_array_length(v_claim->'evidence') = 0
         or exists (
       select 1
         from jsonb_array_elements(v_claim->'evidence') evidence
        where coalesce(evidence->>'sourceId','') <> coalesce(v_candidate.source_snapshot->>'id','')
           or char_length(coalesce(evidence->>'quote','')) < 8
           or position(evidence->>'quote' in v_source_text) = 0
         )
       else true
     end then
    raise exception 'A evidência da afirmação não corresponde literalmente ao snapshot imutável.'
      using errcode = '22023';
  end if;

  select coalesce(max(decision_version),0) + 1 into v_version
    from public.radar_ai_tutor_claim_review_events
   where candidate_id = p_candidate_id and claim_index = p_claim_index;

  insert into public.radar_ai_tutor_claim_review_events
    (candidate_id, claim_index, decision, rationale, reviewer_id, decision_version)
  values
    (p_candidate_id, p_claim_index, p_decision, v_rationale, auth.uid(), v_version);

  select count(distinct claim_index) into v_reviewed_count
    from (
      select distinct on (claim_index) claim_index, decision
        from public.radar_ai_tutor_claim_review_events
       where candidate_id = p_candidate_id
       order by claim_index, decision_version desc
    ) latest;

  if v_reviewed_count < v_claim_count then
    v_status := 'pending';
  else
    select case
      when bool_or(decision = 'contradicted') then 'rejected'
      when bool_or(decision = 'needs_specialist_review') then 'specialist_review_required'
      when bool_or(decision = 'insufficient_evidence') then 'insufficient_evidence'
      when bool_and(decision = 'supported') then 'approved'
      else 'pending'
    end into v_status
    from (
      select distinct on (claim_index) claim_index, decision
        from public.radar_ai_tutor_claim_review_events
       where candidate_id = p_candidate_id
       order by claim_index, decision_version desc
    ) latest;
  end if;

  update public.radar_ai_tutor_candidates
     set status = v_status,
         finalized_at = case when v_status = 'pending' then null else now() end
   where id = p_candidate_id;

  return jsonb_build_object(
    'candidate_id', p_candidate_id,
    'claim_index', p_claim_index,
    'decision', p_decision,
    'decision_version', v_version,
    'reviewed_count', v_reviewed_count,
    'claim_count', v_claim_count,
    'status', v_status
  );
end;
$$;

revoke all on function public.review_radar_ai_tutor_claim(uuid, integer, text, text) from public, anon;
grant execute on function public.review_radar_ai_tutor_claim(uuid, integer, text, text) to authenticated;

comment on table public.radar_ai_tutor_candidates is
  'Immutable tutor answer and source snapshot awaiting per-claim human evidence review; not a student-facing approval signal.';
comment on table public.radar_ai_tutor_claim_review_events is
  'Append-only per-claim human review decisions. New decisions create a higher decision_version; rows are never updated or deleted.';

-- Shared, atomic sliding-window rate limit for AI question explanations.
-- The private event ledger is shared by all Edge Function isolates.
create table if not exists private.study_question_explanation_rate_limit_events (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  created_at timestamptz not null default clock_timestamp()
);

create index if not exists study_question_explanation_rate_limit_user_created_idx
  on private.study_question_explanation_rate_limit_events (user_id, created_at desc);

create index if not exists study_question_explanation_rate_limit_created_idx
  on private.study_question_explanation_rate_limit_events (created_at);

alter table private.study_question_explanation_rate_limit_events enable row level security;
revoke all on table private.study_question_explanation_rate_limit_events
  from public, anon, authenticated, service_role;

create or replace function public.consume_study_question_explanation_rate_limit(
  p_user_id uuid,
  p_limit integer default 8,
  p_window_seconds integer default 60
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_now timestamptz;
  v_cutoff timestamptz;
  v_request_count bigint;
begin
  if p_user_id is null
     or p_limit is null or p_limit < 1 or p_limit > 100
     or p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 3600 then
    raise exception 'invalid study question explanation rate limit arguments'
      using errcode = '22023';
  end if;

  -- Serialize requests for the same user across every database connection/isolate.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'study-question-explanation:' || p_user_id::text,
      0
    )
  );

  -- Take the timestamp after acquiring the per-user lock, not before waiting.
  v_now := pg_catalog.clock_timestamp();
  v_cutoff := v_now - pg_catalog.make_interval(secs => p_window_seconds);

  -- Opportunistic bounded cleanup prevents inactive users' old events accumulating.
  delete from private.study_question_explanation_rate_limit_events
  where id in (
    select id
    from private.study_question_explanation_rate_limit_events
    where created_at < v_now - interval '1 day'
    order by created_at
    limit 500
  );

  delete from private.study_question_explanation_rate_limit_events
  where user_id = p_user_id
    and created_at <= v_cutoff;

  select count(*)
    into v_request_count
    from private.study_question_explanation_rate_limit_events
    where user_id = p_user_id
      and created_at > v_cutoff;

  if v_request_count >= p_limit then
    return false;
  end if;

  insert into private.study_question_explanation_rate_limit_events (user_id, created_at)
  values (p_user_id, v_now);

  return true;
end;
$function$;

revoke all on function public.consume_study_question_explanation_rate_limit(uuid, integer, integer)
  from public, anon, authenticated;
grant execute on function public.consume_study_question_explanation_rate_limit(uuid, integer, integer)
  to service_role;

comment on table private.study_question_explanation_rate_limit_events is
  'Private per-user event ledger for the atomic sliding-window rate limit on AI study question explanations.';

-- Restrict the tutor service role to invalidation only.
-- Student-facing approval must remain exclusively derived from explicit admin claim reviews.

revoke update (status, finalized_at)
  on table public.radar_ai_tutor_candidates
  from service_role;

create or replace function public.invalidate_radar_ai_tutor_candidate(
  p_candidate_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Apenas o serviço interno pode invalidar candidatos do Professor IA.'
      using errcode = '42501';
  end if;

  if p_candidate_id is null then
    return false;
  end if;

  update public.radar_ai_tutor_candidates
     set status = 'invalidated',
         finalized_at = now()
   where id = p_candidate_id
     and status <> 'invalidated';

  return found;
end;
$$;

revoke all on function public.invalidate_radar_ai_tutor_candidate(uuid)
  from public, anon, authenticated;
grant execute on function public.invalidate_radar_ai_tutor_candidate(uuid)
  to service_role;

comment on function public.invalidate_radar_ai_tutor_candidate(uuid) is
  'Internal-only lifecycle operation: service_role may invalidate stale tutor candidates but cannot directly approve or otherwise alter review status.';

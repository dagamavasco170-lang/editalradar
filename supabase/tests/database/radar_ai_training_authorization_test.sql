-- Keep the unverified project-wide official-exam training grant inactive.
begin;
select plan(2);

select ok(
  not exists (
    select 1
    from public.radar_ai_training_authorizations
    where authorization_key = 'project-owner-official-exam-corpus-2026-11-28'
      and is_active = true
  ),
  'unverified global official-exam training authorization remains inactive'
);

select ok(
  not has_table_privilege('anon', 'public.radar_ai_training_authorizations', 'SELECT')
  and not has_table_privilege('authenticated', 'public.radar_ai_training_authorizations', 'SELECT'),
  'authorization ledger is not readable by client roles'
);

select * from finish();
rollback;

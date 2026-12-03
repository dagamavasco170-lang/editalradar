-- The global grant remains recorded but inactive until provenance and scope are reviewed.
begin;

select plan(3);

select ok(
  exists (
    select 1
    from public.radar_ai_training_authorizations
    where authorization_key = 'project-owner-official-exam-corpus-2026-11-28'
      and is_active = false
  ),
  'the unverified project-wide training grant remains recorded and inactive'
);

select is(
  (select count(*) from public.radar_ai_training_authorizations
   where authorization_key = 'project-owner-official-exam-corpus-2026-11-28'),
  1::bigint,
  'pausing the grant does not delete its audit-ledger row'
);

select ok(
  not has_table_privilege('anon','public.radar_ai_training_authorizations','SELECT')
  and not has_table_privilege('authenticated','public.radar_ai_training_authorizations','SELECT'),
  'client roles cannot read the training-authorization ledger'
);

select * from finish();
rollback;

create table if not exists public.radar_ai_training_authorizations (
  id uuid primary key default gen_random_uuid(),
  authorization_key text not null unique,
  scope text not null check (scope = 'official_exam_questions'),
  rights_basis text not null check (rights_basis = 'official_publication'),
  authorization_statement text not null,
  source_context text not null,
  confirmed_at timestamptz not null,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.radar_ai_training_authorizations enable row level security;
revoke all on public.radar_ai_training_authorizations from anon, authenticated;
grant all on public.radar_ai_training_authorizations to service_role;

comment on table public.radar_ai_training_authorizations is
  'Audit ledger for project-level authorization grants used by automated Radar AI training curation.';

insert into public.radar_ai_training_authorizations (
  authorization_key, scope, rights_basis, authorization_statement, source_context, confirmed_at, is_active
) values (
  'project-owner-official-exam-corpus-2026-11-28',
  'official_exam_questions',
  'official_publication',
  'The project requester explicitly confirmed that all official exam questions and papers in the EditalRadar corpus are authorized for training use, and instructed the project to proceed without repetitive item-by-item authorization.',
  'Explicit user confirmation in the EditalRadar project conversation dated 2026-11-28. This records the user-provided authorization statement; it is not an independent legal determination or a claim of authenticated Supabase identity.',
  '2026-11-28T23:19:00-03:00'::timestamptz,
  true
)
on conflict (authorization_key) do update set
  authorization_statement = excluded.authorization_statement,
  source_context = excluded.source_context,
  is_active = true;

alter table public.radar_ai_training_examples
  add column if not exists authorization_id uuid references public.radar_ai_training_authorizations(id) on delete restrict,
  add column if not exists curation_method text not null default 'manual';

alter table public.radar_ai_training_examples
  drop constraint if exists radar_ai_training_examples_review_status_check,
  drop constraint if exists radar_ai_training_examples_check,
  drop constraint if exists radar_ai_training_examples_training_rights_approval_check;

alter table public.radar_ai_training_examples
  add constraint radar_ai_training_examples_review_status_check
    check (review_status = any (array['pending','approved','rejected','auto_approved'])),
  add constraint radar_ai_training_examples_check
    check ((review_status = any (array['approved','rejected','auto_approved'])) = (reviewed_at is not null)),
  add constraint radar_ai_training_examples_curation_method_check
    check (curation_method = any (array['manual','automated_quality_gate'])),
  add constraint radar_ai_training_examples_training_rights_approval_check
    check (
      review_status not in ('approved','auto_approved')
      or (
        training_rights_basis is not null
        and training_rights_proof_url ~ '^https://'
        and char_length(btrim(coalesce(training_rights_note,''))) >= 20
        and training_rights_checked_at is not null
        and (
          (
            review_status = 'approved'
            and curation_method = 'manual'
            and reviewed_by is not null
            and training_rights_checked_by is not null
          )
          or
          (
            review_status = 'auto_approved'
            and curation_method = 'automated_quality_gate'
            and authorization_id is not null
            and reviewed_by is null
            and training_rights_checked_by is null
          )
        )
      )
    ) not valid;

create index if not exists radar_ai_training_examples_authorization_idx
  on public.radar_ai_training_examples (authorization_id)
  where authorization_id is not null;

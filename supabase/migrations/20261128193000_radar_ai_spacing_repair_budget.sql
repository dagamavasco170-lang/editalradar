-- Budget separado para a recuperação de espaçamento pelo Radar AI.
-- Não consome a cota diária de geração normal de questões.

create table if not exists public.study_question_spacing_repair_runs (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'running'
    check (status in ('running','completed','failed')),
  requested_count smallint not null default 0
    check (requested_count between 0 and 8),
  repaired_count smallint not null default 0
    check (repaired_count between 0 and 8),
  error_summary text not null default '',
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint study_question_spacing_repair_runs_completion_check
    check ((status = 'running' and completed_at is null) or (status <> 'running' and completed_at is not null))
);

create index if not exists study_question_spacing_repair_runs_started_idx
  on public.study_question_spacing_repair_runs(started_at desc);

alter table public.study_question_spacing_repair_runs enable row level security;
revoke all on public.study_question_spacing_repair_runs from public, anon, authenticated;
grant select, insert, update on public.study_question_spacing_repair_runs to service_role;

comment on table public.study_question_spacing_repair_runs is
  'Auditoria e limite diário separado das chamadas Gemini usadas pelo Radar AI para restaurar somente espaços ausentes em questões oficiais.';

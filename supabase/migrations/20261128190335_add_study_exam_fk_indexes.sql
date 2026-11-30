-- Add indexes for foreign keys flagged by Supabase Performance Advisor.
-- These indexes improve joins and parent-row update/delete checks.
create index if not exists study_exam_question_imports_created_by_idx
  on public.study_exam_question_imports (created_by);

create index if not exists study_exam_question_imports_published_question_id_idx
  on public.study_exam_question_imports (published_question_id);

create index if not exists study_exam_question_imports_reviewed_by_idx
  on public.study_exam_question_imports (reviewed_by);

create index if not exists study_exam_sources_last_ingested_run_idx
  on public.study_exam_sources (last_ingested_run);

create index if not exists study_exam_sources_question_reuse_reviewed_by_idx
  on public.study_exam_sources (question_reuse_reviewed_by);

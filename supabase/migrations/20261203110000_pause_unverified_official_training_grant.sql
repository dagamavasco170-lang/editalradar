-- Pause the project-wide training grant until its original authorization scope is verified.
-- This reversible change preserves every existing training example and authorization row.
update public.radar_ai_training_authorizations
set is_active = false
where authorization_key = 'project-owner-official-exam-corpus-2026-11-28'
  and is_active = true;

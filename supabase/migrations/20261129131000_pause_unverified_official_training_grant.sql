-- Pause the project-wide official-exam training authorization until its provenance is verified.
-- This is reversible and intentionally preserves existing training examples.
update public.radar_ai_training_authorizations
set is_active = false
where authorization_key = 'project-owner-official-exam-corpus-2026-11-28'
  and is_active = true;

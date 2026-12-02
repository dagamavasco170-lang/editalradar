-- Generic AI-generated content must never enter the published exam-question catalog.
-- The only published corpus is grounded in official exam publications with traceable provenance.

alter table public.study_questions
  add constraint study_questions_ai_generated_unpublished_check
  check (origin <> 'ai_generated' or published = false);

comment on constraint study_questions_ai_generated_unpublished_check
  on public.study_questions is
  'Blocks publication of generic AI-generated questions; official exam questions must originate from verified exam-PDF ingestion.';

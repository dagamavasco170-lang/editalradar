-- Preserve deterministic extraction quality signals with every staged question.
-- This metadata is advisory only; publication still requires explicit admin review.
alter table public.study_exam_question_imports
  add column if not exists quality_review jsonb;

alter table public.study_exam_question_imports
  drop constraint if exists study_exam_question_imports_quality_review_object_check;

alter table public.study_exam_question_imports
  add constraint study_exam_question_imports_quality_review_object_check
  check (
    quality_review is null
    or (
      jsonb_typeof(quality_review) = 'object'
      and quality_review ->> 'autoPublishAllowed' = 'false'
      and quality_review ->> 'humanReviewRequired' = 'true'
      and jsonb_typeof(coalesce(quality_review -> 'flags', '[]'::jsonb)) = 'array'
    )
  );

comment on column public.study_exam_question_imports.quality_review is
  'Alertas estruturados de qualidade da extração; informativos, não substituem revisão visual, gabarito definitivo ou análise de direitos.';

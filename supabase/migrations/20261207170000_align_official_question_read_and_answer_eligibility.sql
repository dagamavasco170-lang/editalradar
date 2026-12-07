-- Official exam questions require explicit admin approval before publication.
-- Quarantine legacy automatic approvals; they remain available for review.
-- Keep the import queue consistent with the question rows being quarantined.
update public.study_exam_question_imports as imports
set
  status = 'quarantined',
  review_notes = concat_ws(
    E'\\n',
    nullif(imports.review_notes, ''),
    'Automatic approval revoked: official question requires source-fidelity review and explicit admin approval.'
  ),
  updated_at = now()
from public.study_questions as questions
where imports.published_question_id = questions.id
  and imports.status = 'published'
  and questions.origin = 'exam_import'
  and questions.license_status = 'official_publication'
  and questions.rights_basis = 'official_publication'
  and questions.published = true
  and questions.review_status = 'auto_approved';

update public.study_questions
set
  published = false,
  review_status = 'manual_review',
  updated_at = now()
where origin = 'exam_import'
  and license_status = 'official_publication'
  and rights_basis = 'official_publication'
  and published = true
  and review_status = 'auto_approved';

alter table public.study_questions
  drop constraint if exists study_questions_official_approval_check;

alter table public.study_questions
  add constraint study_questions_official_approval_check
  check (
    origin <> 'exam_import'
    or license_status <> 'official_publication'
    or rights_basis <> 'official_publication'
    or published = false
    or review_status = 'admin_approved'
  );

-- Add approved official PDFs without changing licensed-content/admin access.
drop policy if exists read_approved_official_publication_questions
  on public.study_questions;

create policy read_approved_official_publication_questions
  on public.study_questions
  for select
  to anon, authenticated
  using (
    published = true
    and license_status = 'official_publication'
    and origin = 'exam_import'
    and rights_basis = 'official_publication'
    and review_status = 'admin_approved'
  );

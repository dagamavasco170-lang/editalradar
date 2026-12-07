-- Official exam questions require explicit admin approval before publication.
-- Quarantine the legacy automatic approvals; they remain available for review.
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
    drop constraint if exists
        study_questions_official_publication_requires_admin_approval_check;

alter table public.study_questions
    add constraint study_questions_official_publication_requires_admin_approval_check
    check (
        origin <> 'exam_import'
        or license_status <> 'official_publication'
        or rights_basis <> 'official_publication'
        or published = false
        or review_status = 'admin_approved'
    );

-- This is an additional permissive SELECT policy. The existing policy continues
-- to serve licensed content and admin review; this one adds approved official PDFs.
drop policy if exists "Read approved official publication questions"
    on public.study_questions;

create policy "Read approved official publication questions"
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

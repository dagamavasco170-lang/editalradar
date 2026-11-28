-- Optimize study-exam RLS predicates and remove redundant permissive policies.
-- Authorization semantics are preserved: admins retain write access and published
-- sources remain readable to anon/authenticated users.

drop policy if exists "Admins manage official exam sources" on public.study_exam_sources;
drop policy if exists "Read published official exam sources" on public.study_exam_sources;

drop policy if exists "Admins delete official exam question imports" on public.study_exam_question_imports;
create policy "Admins delete official exam question imports"
on public.study_exam_question_imports for delete to authenticated
using (coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin');

drop policy if exists "Admins insert official exam question imports" on public.study_exam_question_imports;
create policy "Admins insert official exam question imports"
on public.study_exam_question_imports for insert to authenticated
with check (
  coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin'
  and created_by = (select auth.uid())
);

drop policy if exists "Admins read official exam question imports" on public.study_exam_question_imports;
create policy "Admins read official exam question imports"
on public.study_exam_question_imports for select to authenticated
using (coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin');

drop policy if exists "Admins update official exam question imports" on public.study_exam_question_imports;
create policy "Admins update official exam question imports"
on public.study_exam_question_imports for update to authenticated
using (coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin')
with check (
  coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin'
  and created_by is not null
);

drop policy if exists "Admins can delete official exam sources" on public.study_exam_sources;
create policy "Admins can delete official exam sources"
on public.study_exam_sources for delete to authenticated
using (coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin');

drop policy if exists "Admins can insert official exam sources" on public.study_exam_sources;
create policy "Admins can insert official exam sources"
on public.study_exam_sources for insert to authenticated
with check (coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin');

drop policy if exists "Admins can update official exam sources" on public.study_exam_sources;
create policy "Admins can update official exam sources"
on public.study_exam_sources for update to authenticated
using (coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin')
with check (coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin');

drop policy if exists "Read published exam sources or admin review" on public.study_exam_sources;
create policy "Read published exam sources or admin review"
on public.study_exam_sources for select to anon, authenticated
using (
  published = true
  or coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin'
);

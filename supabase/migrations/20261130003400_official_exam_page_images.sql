-- Preserva a página original da prova em paralelo ao texto estruturado.
-- O bucket é privado: itens pendentes só podem ser vistos por administradores.
alter table public.study_exam_question_imports
  add column if not exists source_page_image_path text;
alter table public.study_questions
  add column if not exists source_page_image_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('official-exam-question-images', 'official-exam-question-images', false, 5242880, array['image/jpeg'])
on conflict (id) do update
set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg'];

drop policy if exists "Admins manage official exam page images" on storage.objects;
create policy "Admins manage official exam page images"
on storage.objects for all to authenticated
using (
  bucket_id = 'official-exam-question-images'
  and coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin'
)
with check (
  bucket_id = 'official-exam-question-images'
  and coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin'
);

drop policy if exists "Read published official exam page images" on storage.objects;
create policy "Read published official exam page images"
on storage.objects for select to anon, authenticated
using (
  bucket_id = 'official-exam-question-images'
  and exists (
    select 1 from public.study_questions q
    where q.source_page_image_path = storage.objects.name
      and q.published = true
      and q.origin = 'exam_import'
      and q.review_status = 'admin_approved'
  )
);

create or replace function public.attach_official_exam_page_image()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
begin
  if new.origin = 'exam_import' and new.source_page_image_path is null then
    select i.source_page_image_path
      into new.source_page_image_path
      from public.study_exam_question_imports i
     where i.source_document_sha256 = new.source_document_sha256
       and i.source_page = new.source_page
       and i.source_question_number = new.source_question_number
     limit 1;
  end if;
  return new;
end;
$$;

drop trigger if exists attach_official_exam_page_image on public.study_questions;
create trigger attach_official_exam_page_image
before insert on public.study_questions
for each row execute function public.attach_official_exam_page_image();

comment on column public.study_exam_question_imports.source_page_image_path is
  'Caminho privado da imagem JPEG da página original; exibido na revisão e publicado somente após aprovação.';
comment on column public.study_questions.source_page_image_path is
  'Caminho da imagem da página original da prova; leitura permitida somente quando a questão estiver publicada e aprovada.';

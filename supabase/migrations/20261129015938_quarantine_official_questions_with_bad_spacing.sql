-- Retira do catálogo questões oficiais cuja extração voltou a indicar palavras concatenadas.
-- Preserva o ID, a resposta e o histórico; uma reextração limpa pode republicar o mesmo item.

create or replace function public.quarantine_study_exam_question_import_automated(
  p_source_document_sha256 text,
  p_source_page integer,
  p_source_question_number integer,
  p_reason text default '',
  p_run_id uuid default null
)
returns bigint
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_question_id bigint;
  v_now timestamptz := now();
  v_reason text := left(
    coalesce(nullif(btrim(p_reason), ''), 'Espaçamento entre palavras suspeito na extração do PDF.'),
    800
  );
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'Somente a automação de servidor pode colocar questões em quarentena.'
      using errcode = '42501';
  end if;

  if p_run_id is null then
    raise exception 'A execução de auditoria é obrigatória para quarentena automática.'
      using errcode = '22023';
  end if;

  if coalesce(p_source_document_sha256, '') !~ '^[0-9a-f]{64}$'
     or coalesce(p_source_page, 0) < 1
     or coalesce(p_source_question_number, 0) < 1 then
    raise exception 'A identidade de origem da questão é inválida.'
      using errcode = '22023';
  end if;

  if not exists (
    select 1
      from public.study_exam_ingestion_runs r
     where r.id = p_run_id
       and r.mode = 'publish'
       and r.status = 'running'
  ) then
    raise exception 'A execução de publicação não está ativa ou não corresponde à auditoria.'
      using errcode = '22023';
  end if;

  -- A identidade estável do item é hash do PDF + página + número original.
  -- Não removemos a questão nem a resposta: apenas impedimos sua exibição pública.
  select q.id
    into v_question_id
    from public.study_questions q
   where q.origin = 'exam_import'
     and q.source_document_sha256 = p_source_document_sha256
     and q.source_page = p_source_page
     and q.source_question_number = p_source_question_number
   for update;

  if v_question_id is null then
    return null;
  end if;

  update public.study_questions
     set published = false,
         review_status = 'manual_review',
         reviewed_at = v_now,
         updated_at = v_now
   where id = v_question_id;

  -- Mantém published_question_id para preservar a proveniência e permitir
  -- reimportação corretiva no mesmo registro, sem gerar duplicata.
  update public.study_exam_question_imports
     set status = 'quarantined',
         reviewed_at = v_now,
         auto_reviewed_at = v_now,
         review_notes = left(
           concat_ws(
             ' ',
             nullif(btrim(review_notes), ''),
             'Quarentena automática: ' || v_reason,
             'Execução: ' || p_run_id::text
           ),
           4000
         ),
         updated_at = v_now
   where source_document_sha256 = p_source_document_sha256
     and source_page = p_source_page
     and source_question_number = p_source_question_number
     and status in ('pending', 'published', 'quarantined');

  return v_question_id;
end;
$$;

revoke all on function public.quarantine_study_exam_question_import_automated(text, integer, integer, text, uuid)
  from public, anon, authenticated;
grant execute on function public.quarantine_study_exam_question_import_automated(text, integer, integer, text, uuid)
  to service_role;

comment on function public.quarantine_study_exam_question_import_automated(text, integer, integer, text, uuid) is
  'Retira do catálogo questões oficiais com espaçamento suspeito, preservando questão, gabarito, ID e histórico para reextração corretiva.';

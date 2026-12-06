-- Auditable, administrator-only remediation for official exam imports.
-- Remediation snapshots the manifest, linked catalog row and answer,
-- then repairs the identity and returns it to the human-review queue.
-- It never publishes a question by itself.

create table if not exists
    public.study_exam_question_import_remediation_audit (
    id bigint generated always as identity primary key,
    import_id bigint not null,
    question_id bigint not null,
    actor_id uuid not null,
    snapshot jsonb not null,
    snapshot_sha256 text not null
        check (snapshot_sha256 ~ '^[0-9a-f]{64}

alter table public.study_exam_question_import_remediation_audit
    enable row level security;
drop policy if exists study_exam_remediation_audit_admin_read
on public.study_exam_question_import_remediation_audit;
create policy study_exam_remediation_audit_admin_read
on public.study_exam_question_import_remediation_audit
for select to authenticated
using (
    coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin'
);
revoke all on public.study_exam_question_import_remediation_audit
from anon, authenticated;
grant select on public.study_exam_question_import_remediation_audit
to authenticated;

create or replace function
public.prevent_study_exam_remediation_audit_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception 'O histórico de remediação é imutável.'
    using errcode = '42501';
end;
$$;

drop trigger if exists study_exam_remediation_audit_immutable
on public.study_exam_question_import_remediation_audit;
create trigger study_exam_remediation_audit_immutable
before update or delete on public.study_exam_question_import_remediation_audit
for each row
execute function public.prevent_study_exam_remediation_audit_mutation();

create or replace function public.remediate_study_exam_question_import(
    p_import_id bigint,
    p_prompt text,
    p_options jsonb,
    p_answer text,
    p_explanation text,
    p_review_notes text,
    p_source_page_image_paths text [],
    p_admin_confirmation boolean
)
returns bigint
language plpgsql
security definer
set search_path = pg_catalog, public, storage, auth, extensions
as $function$
declare
  v_import public.study_exam_question_imports%rowtype;
  v_question public.study_questions%rowtype;
  v_answer_row public.study_question_answers%rowtype;
  v_snapshot jsonb;
  v_payload jsonb;
  v_fingerprint text;
  v_normalized text;
  v_answer text := lower(btrim(coalesce(p_answer, '')));
  v_now timestamptz := now();
  v_audit_id bigint;
  v_image_count integer;
begin
  if auth.uid() is null
     or coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin' then
    raise exception 'Apenas administradores podem remediar questões em quarentena.'
      using errcode = '42501';
  end if;

  if p_admin_confirmation is distinct from true then
    raise exception 'A conferência humana do PDF, gabarito e direitos precisa ser confirmada.'
      using errcode = '22023';
  end if;

  if char_length(btrim(coalesce(p_prompt, ''))) < 20
     or char_length(p_prompt) > 5000
     or char_length(coalesce(p_explanation, '')) > 5000
     or char_length(btrim(coalesce(p_review_notes, ''))) < 80
     or char_length(p_review_notes) > 3800 then
    raise exception 'Enunciado ou justificativa de remediação fora dos limites.'
      using errcode = '22023';
  end if;

  if p_options is null or jsonb_typeof(p_options) is distinct from 'array' then
    raise exception 'As alternativas precisam ser informadas em uma lista JSON.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_options) < 2
     or jsonb_array_length(p_options) > 6
     or (select count(distinct lower(coalesce(option_row.value ->> 'id', '')))
           from jsonb_array_elements(p_options) option_row(value))
        <> jsonb_array_length(p_options) then
    raise exception 'Quantidade ou identificadores de alternativas inválidos.'
      using errcode = '22023';
  end if;

  select *
    into v_import
    from public.study_exam_question_imports
   where id = p_import_id
     and status = 'quarantined'
   for update;

  if not found then
    raise exception 'Importação inexistente ou não está em quarentena.'
      using errcode = 'P0002';
  end if;

  if v_import.published_question_id is null then
    raise exception 'A remediação exige questão de catálogo vinculada; órfãs precisam de fluxo específico.'
      using errcode = '22023';
  end if;

  select *
    into v_question
    from public.study_questions
   where id = v_import.published_question_id
     and origin = 'exam_import'
     and published = false
     and review_status = 'manual_review'
   for update;

  if not found then
    raise exception 'A questão vinculada não está na revisão manual não publicada.'
      using errcode = '22023';
  end if;

  if v_import.rights_basis <> 'official_publication'
     or v_import.official_release_verified is not true
     or coalesce(v_import.source_url, '') !~ '^https://'
     or coalesce(v_import.exam_pdf_url, '') !~ '^https://'
     or coalesce(v_import.source_document_sha256, '') !~ '^[0-9a-f]{64}$'
     or coalesce(v_import.gabarito_source_url, '') !~ '^https://'
     or coalesce(v_import.gabarito_document_sha256, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'Proveniência oficial, hash do PDF e gabarito definitivo são obrigatórios.'
      using errcode = '22023';
  end if;

  if v_answer = ''
     or lower(coalesce(v_import.suggested_answer, '')) <> v_answer
     or not exists (
       select 1
         from jsonb_array_elements(p_options) option_row(value)
        where lower(coalesce(option_row.value ->> 'id', '')) = v_answer
     ) then
    raise exception 'A resposta conferida precisa coincidir com o gabarito oficial e uma alternativa.'
      using errcode = '22023';
  end if;

  if exists (
    select 1
      from jsonb_array_elements(p_options) option_row(value)
     where coalesce(option_row.value ->> 'id', '') = ''
        or char_length(btrim(coalesce(option_row.value ->> 'text', ''))) < 2
  ) then
    raise exception 'Todas as alternativas precisam ter identificador e texto.'
      using errcode = '22023';
  end if;

  if p_source_page_image_paths is null
     or coalesce(array_length(p_source_page_image_paths, 1), 0) < 1 then
    raise exception 'A imagem original da página precisa estar arquivada para remediação.'
      using errcode = '22023';
  end if;

  select count(*)
    into v_image_count
    from unnest(p_source_page_image_paths) as requested(path)
    join storage.objects object_row
      on object_row.bucket_id = 'official-exam-question-images'
     and object_row.name = requested.path
   where requested.path is not null
     and requested.path <> '';

  if v_image_count <> cardinality(p_source_page_image_paths) then
    raise exception 'Uma ou mais imagens originais informadas não existem no bucket oficial privado.'
      using errcode = '22023';
  end if;

  v_normalized := btrim(regexp_replace(
    regexp_replace(
      lower(normalize(normalize(
        p_prompt || ' ' ||
        (select string_agg(
          (option_row.value ->> 'id') || ' ' || (option_row.value ->> 'text'),
          ' ' order by option_row.ordinality
        )
        from jsonb_array_elements(p_options) with ordinality option_row(value, ordinality)),
        NFKC), NFD)),
      U&'[\\0300-\\036F]', '', 'g'),
    '[^[:alnum:]]+', ' ', 'g'
  ));
  v_fingerprint := encode(digest(convert_to(v_normalized, 'UTF8'), 'sha256'), 'hex');

  if exists (
    select 1
      from public.study_exam_question_imports other
     where other.id <> v_import.id
       and other.fingerprint = v_fingerprint
       and other.status in ('pending', 'published')
  ) or exists (
    select 1
      from public.study_questions other
     where other.id <> v_question.id
       and other.origin = 'exam_import'
       and other.source_fingerprint = v_fingerprint
  ) then
    raise exception 'A fingerprint corrigida já pertence a outra questão; reconcilie a duplicidade.'
      using errcode = '23505';
  end if;

  v_snapshot := jsonb_build_object(
    'import', to_jsonb(v_import),
    'question', to_jsonb(v_question),
    'answer', (select to_jsonb(answer_row)
                 from public.study_question_answers answer_row
                where answer_row.question_id = v_question.id)
  );
  v_payload := jsonb_build_object(
    'prompt', p_prompt,
    'options', p_options,
    'answer', v_answer,
    'fingerprint', v_fingerprint,
    'source_page_image_paths', to_jsonb(p_source_page_image_paths)
  );

  insert into public.study_exam_question_import_remediation_audit (
    import_id, question_id, actor_id, snapshot, snapshot_sha256,
    repaired_payload, review_notes
  ) values (
    v_import.id, v_question.id, auth.uid(), v_snapshot,
    encode(digest(convert_to(v_snapshot::text, 'UTF8'), 'sha256'), 'hex'),
    v_payload, btrim(p_review_notes)
  )
  returning id into v_audit_id;

  update public.study_exam_question_imports
     set prompt = p_prompt,
         options = p_options,
         fingerprint = v_fingerprint,
         suggested_answer = v_answer,
         source_page_image_path = p_source_page_image_paths[1],
         status = 'pending',
         rights_review_status = 'not_reviewed',
         reviewed_by = null,
         reviewed_at = null,
         review_notes = left(
           concat_ws(E'\\n',
             nullif(review_notes, ''),
             'REMEDIAÇÃO AUDITÁVEL #' || v_audit_id::text ||
             ' · snapshot SHA-256 ' ||
             (select snapshot_sha256
                from public.study_exam_question_import_remediation_audit
               where id = v_audit_id),
             'Revisão humana registrada; publicação ainda pendente de aprovação administrativa.'
           ), 4000),
         updated_at = v_now
   where id = v_import.id;

  update public.study_questions
     set prompt = p_prompt,
         options = p_options,
         source_fingerprint = v_fingerprint,
         source_page_image_path = p_source_page_image_paths[1],
         published = false,
         review_status = 'manual_review',
         reviewed_at = null,
         updated_at = v_now
   where id = v_question.id;

  update public.study_question_answers
     set answer = v_answer,
         explanation = coalesce(nullif(btrim(p_explanation), ''), explanation),
         updated_at = v_now
   where question_id = v_question.id;

  if not found then
    insert into public.study_question_answers (question_id, answer, explanation)
    values (v_question.id, v_answer, coalesce(nullif(btrim(p_explanation), ''), 'Gabarito conferido no documento definitivo da banca.'));
  end if;

  return v_question.id;
end;
$function$;

revoke all on function public.remediate_study_exam_question_import(
    bigint, text, jsonb, text, text, text, text [], boolean
) from public, anon;
grant execute on function public.remediate_study_exam_question_import(
    bigint, text, jsonb, text, text, text, text [], boolean
) to authenticated;

comment on table public.study_exam_question_import_remediation_audit is
'Immutable pre-remediation snapshots for official exam imports.';
),
    repaired_payload jsonb not null,
    review_notes text not null,
    created_at timestamptz not null default now()
);

alter table public.study_exam_question_import_remediation_audit enable row level security;
drop policy if exists study_exam_remediation_audit_admin_read
  on public.study_exam_question_import_remediation_audit;
create policy study_exam_remediation_audit_admin_read
  on public.study_exam_question_import_remediation_audit
  for select to authenticated
  using (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin');
revoke all on public.study_exam_question_import_remediation_audit from anon, authenticated;
grant select on public.study_exam_question_import_remediation_audit to authenticated;

create or replace function public.prevent_study_exam_remediation_audit_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception 'O histórico de remediação é imutável.'
    using errcode = '42501';
end;
$$;

drop trigger if exists study_exam_remediation_audit_immutable
  on public.study_exam_question_import_remediation_audit;
create trigger study_exam_remediation_audit_immutable
before update or delete on public.study_exam_question_import_remediation_audit
for each row execute function public.prevent_study_exam_remediation_audit_mutation();

create or replace function public.remediate_study_exam_question_import(
  p_import_id bigint,
  p_prompt text,
  p_options jsonb,
  p_answer text,
  p_explanation text,
  p_review_notes text,
  p_source_page_image_paths text[],
  p_admin_confirmation boolean
)
returns bigint
language plpgsql
security definer
set search_path = pg_catalog, public, storage, auth, extensions
as $function$
declare
  v_import public.study_exam_question_imports%rowtype;
  v_question public.study_questions%rowtype;
  v_answer_row public.study_question_answers%rowtype;
  v_snapshot jsonb;
  v_payload jsonb;
  v_fingerprint text;
  v_normalized text;
  v_answer text := lower(btrim(coalesce(p_answer, '')));
  v_now timestamptz := now();
  v_audit_id bigint;
  v_image_count integer;
begin
  if auth.uid() is null
     or coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin' then
    raise exception 'Apenas administradores podem remediar questões em quarentena.'
      using errcode = '42501';
  end if;

  if p_admin_confirmation is distinct from true then
    raise exception 'A conferência humana do PDF, gabarito e direitos precisa ser confirmada.'
      using errcode = '22023';
  end if;

  if char_length(btrim(coalesce(p_prompt, ''))) < 20
     or char_length(p_prompt) > 5000
     or char_length(coalesce(p_explanation, '')) > 5000
     or char_length(btrim(coalesce(p_review_notes, ''))) < 80
     or char_length(p_review_notes) > 3800 then
    raise exception 'Enunciado ou justificativa de remediação fora dos limites.'
      using errcode = '22023';
  end if;

  if p_options is null or jsonb_typeof(p_options) is distinct from 'array' then
    raise exception 'As alternativas precisam ser informadas em uma lista JSON.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_options) < 2
     or jsonb_array_length(p_options) > 6
     or (select count(distinct lower(coalesce(option_row.value ->> 'id', '')))
           from jsonb_array_elements(p_options) option_row(value))
        <> jsonb_array_length(p_options) then
    raise exception 'Quantidade ou identificadores de alternativas inválidos.'
      using errcode = '22023';
  end if;

  select *
    into v_import
    from public.study_exam_question_imports
   where id = p_import_id
     and status = 'quarantined'
   for update;

  if not found then
    raise exception 'Importação inexistente ou não está em quarentena.'
      using errcode = 'P0002';
  end if;

  if v_import.published_question_id is null then
    raise exception 'A remediação exige questão de catálogo vinculada; órfãs precisam de fluxo específico.'
      using errcode = '22023';
  end if;

  select *
    into v_question
    from public.study_questions
   where id = v_import.published_question_id
     and origin = 'exam_import'
     and published = false
     and review_status = 'manual_review'
   for update;

  if not found then
    raise exception 'A questão vinculada não está na revisão manual não publicada.'
      using errcode = '22023';
  end if;

  if v_import.rights_basis <> 'official_publication'
     or v_import.official_release_verified is not true
     or coalesce(v_import.source_url, '') !~ '^https://'
     or coalesce(v_import.exam_pdf_url, '') !~ '^https://'
     or coalesce(v_import.source_document_sha256, '') !~ '^[0-9a-f]{64}$'
     or coalesce(v_import.gabarito_source_url, '') !~ '^https://'
     or coalesce(v_import.gabarito_document_sha256, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'Proveniência oficial, hash do PDF e gabarito definitivo são obrigatórios.'
      using errcode = '22023';
  end if;

  if v_answer = ''
     or lower(coalesce(v_import.suggested_answer, '')) <> v_answer
     or not exists (
       select 1
         from jsonb_array_elements(p_options) option_row(value)
        where lower(coalesce(option_row.value ->> 'id', '')) = v_answer
     ) then
    raise exception 'A resposta conferida precisa coincidir com o gabarito oficial e uma alternativa.'
      using errcode = '22023';
  end if;

  if exists (
    select 1
      from jsonb_array_elements(p_options) option_row(value)
     where coalesce(option_row.value ->> 'id', '') = ''
        or char_length(btrim(coalesce(option_row.value ->> 'text', ''))) < 2
  ) then
    raise exception 'Todas as alternativas precisam ter identificador e texto.'
      using errcode = '22023';
  end if;

  if p_source_page_image_paths is null
     or coalesce(array_length(p_source_page_image_paths, 1), 0) < 1 then
    raise exception 'A imagem original da página precisa estar arquivada para remediação.'
      using errcode = '22023';
  end if;

  select count(*)
    into v_image_count
    from unnest(p_source_page_image_paths) as requested(path)
    join storage.objects object_row
      on object_row.bucket_id = 'official-exam-question-images'
     and object_row.name = requested.path
   where requested.path is not null
     and requested.path <> '';

  if v_image_count <> cardinality(p_source_page_image_paths) then
    raise exception 'Uma ou mais imagens originais informadas não existem no bucket oficial privado.'
      using errcode = '22023';
  end if;

  v_normalized := btrim(regexp_replace(
    regexp_replace(
      lower(normalize(normalize(
        p_prompt || ' ' ||
        (select string_agg(
          (option_row.value ->> 'id') || ' ' || (option_row.value ->> 'text'),
          ' ' order by option_row.ordinality
        )
        from jsonb_array_elements(p_options) with ordinality option_row(value, ordinality)),
        NFKC), NFD)),
      U&'[\\0300-\\036F]', '', 'g'),
    '[^[:alnum:]]+', ' ', 'g'
  ));
  v_fingerprint := encode(digest(convert_to(v_normalized, 'UTF8'), 'sha256'), 'hex');

  if exists (
    select 1
      from public.study_exam_question_imports other
     where other.id <> v_import.id
       and other.fingerprint = v_fingerprint
       and other.status in ('pending', 'published')
  ) or exists (
    select 1
      from public.study_questions other
     where other.id <> v_question.id
       and other.origin = 'exam_import'
       and other.source_fingerprint = v_fingerprint
  ) then
    raise exception 'A fingerprint corrigida já pertence a outra questão; reconcilie a duplicidade.'
      using errcode = '23505';
  end if;

  v_snapshot := jsonb_build_object(
    'import', to_jsonb(v_import),
    'question', to_jsonb(v_question),
    'answer', (select to_jsonb(answer_row)
                 from public.study_question_answers answer_row
                where answer_row.question_id = v_question.id)
  );
  v_payload := jsonb_build_object(
    'prompt', p_prompt,
    'options', p_options,
    'answer', v_answer,
    'fingerprint', v_fingerprint,
    'source_page_image_paths', to_jsonb(p_source_page_image_paths)
  );

  insert into public.study_exam_question_import_remediation_audit (
    import_id, question_id, actor_id, snapshot, snapshot_sha256,
    repaired_payload, review_notes
  ) values (
    v_import.id, v_question.id, auth.uid(), v_snapshot,
    encode(digest(convert_to(v_snapshot::text, 'UTF8'), 'sha256'), 'hex'),
    v_payload, btrim(p_review_notes)
  )
  returning id into v_audit_id;

  update public.study_exam_question_imports
     set prompt = p_prompt,
         options = p_options,
         fingerprint = v_fingerprint,
         suggested_answer = v_answer,
         source_page_image_path = p_source_page_image_paths[1],
         status = 'pending',
         rights_review_status = 'not_reviewed',
         reviewed_by = null,
         reviewed_at = null,
         review_notes = left(
           concat_ws(E'\\n',
             nullif(review_notes, ''),
             'REMEDIAÇÃO AUDITÁVEL #' || v_audit_id::text ||
             ' · snapshot SHA-256 ' ||
             (select snapshot_sha256
                from public.study_exam_question_import_remediation_audit
               where id = v_audit_id),
             'Revisão humana registrada; publicação ainda pendente de aprovação administrativa.'
           ), 4000),
         updated_at = v_now
   where id = v_import.id;

  update public.study_questions
     set prompt = p_prompt,
         options = p_options,
         source_fingerprint = v_fingerprint,
         source_page_image_path = p_source_page_image_paths[1],
         published = false,
         review_status = 'manual_review',
         reviewed_at = null,
         updated_at = v_now
   where id = v_question.id;

  update public.study_question_answers
     set answer = v_answer,
         explanation = coalesce(nullif(btrim(p_explanation), ''), explanation),
         updated_at = v_now
   where question_id = v_question.id;

  if not found then
    insert into public.study_question_answers (question_id, answer, explanation)
    values (v_question.id, v_answer, coalesce(nullif(btrim(p_explanation), ''), 'Gabarito conferido no documento definitivo da banca.'));
  end if;

  return v_question.id;
end;
$function$;

revoke all on function public.remediate_study_exam_question_import(
  bigint, text, jsonb, text, text, text, text[], boolean
) from public, anon;
grant execute on function public.remediate_study_exam_question_import(
  bigint, text, jsonb, text, text, text, text[], boolean
) to authenticated;

comment on table public.study_exam_question_import_remediation_audit is
  'Snapshots imutáveis antes de cada remediação administrativa de questão oficial em quarentena.';

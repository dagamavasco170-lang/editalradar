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
    snapshot_sha256 text not null check (snapshot_sha256 ~ '^[0-9a-f]{64}$'),
    repaired_payload jsonb not null,
    review_notes text not null,
    created_at timestamptz not null default now()
);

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
drop policy if exists study_exam_remediation_audit_admin_insert
on public.study_exam_question_import_remediation_audit;
create policy study_exam_remediation_audit_admin_insert
on public.study_exam_question_import_remediation_audit
for insert to authenticated
with check (
    coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin'
    and actor_id = (select auth.uid())
);
revoke all on public.study_exam_question_import_remediation_audit
from public, anon, authenticated;
grant select, insert on public.study_exam_question_import_remediation_audit
to authenticated, service_role;
grant usage, select on sequence public.study_exam_question_import_remediation_audit_id_seq
to authenticated, service_role;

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


-- The fingerprint helper mirrors the official-ingestion worker's NFKC/NFD
-- normalization and option order. It is used by both approval and publication.
create or replace function public.fingerprint_official_exam_question(
    p_prompt text,
    p_options jsonb
)
returns text
language sql
immutable
strict
set search_path = pg_catalog, extensions
as $fingerprint$
  select encode(
    extensions.digest(
      convert_to(
        btrim(regexp_replace(
          regexp_replace(
            lower(normalize(normalize(
              coalesce(p_prompt, '') || ' ' ||
              (select string_agg(
                 coalesce(option_row.value ->> 'id', '') || ' ' ||
                 coalesce(option_row.value ->> 'text', ''),
                 ' ' order by option_row.ordinality
               )
               from jsonb_array_elements(p_options)
                 with ordinality option_row(value, ordinality)),
              NFKC), NFD)),
            U&'[\0300-\036F]', '', 'g'),
          '[^[:alnum:]]+', ' ', 'g'
        )),
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );
$fingerprint$;

-- Admins may update an official question only while a matching quarantined or
-- pending import explicitly links to it. This is narrower than allowing all
-- rows whose origin is exam_import.
drop policy if exists "Admins can update study questions" on public.study_questions;
create policy "Admins can update study questions"
on public.study_questions
for update to authenticated
using (
  coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin'
  and (
    origin is distinct from 'exam_import'
    or current_setting('editalradar.official_import_write', true)
       in ('remediation', 'approval')
  )
)
with check (
  coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin'
  and (
    (
      origin is distinct from 'exam_import'
      and (created_by = (select auth.uid()) or origin = 'ai_generated')
    )
    or (
      origin = 'exam_import'
      and current_setting('editalradar.official_import_write', true)
          in ('remediation', 'approval')
      and exists (
        select 1
        from public.study_exam_question_imports linked_import
        where linked_import.published_question_id = study_questions.id
          and linked_import.status in ('quarantined', 'pending')
          and linked_import.source_document_sha256 = study_questions.source_document_sha256
          and linked_import.source_page = study_questions.source_page
          and linked_import.source_question_number = study_questions.source_question_number
          and linked_import.board = study_questions.board
          and linked_import.exam_name = study_questions.exam_name
          and linked_import.exam_year = study_questions.exam_year
          and linked_import.exam_pdf_url = study_questions.source_url
      )
    )
  )
);

revoke all on function public.fingerprint_official_exam_question(text,jsonb)
from public, anon;
grant execute on function public.fingerprint_official_exam_question(text,jsonb)
to authenticated, service_role;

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
security invoker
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
  v_expected_image_paths text[];
  v_original_extraction_fingerprint text;
  v_evidence jsonb;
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

  -- The admin-only transaction context must be active before FOR UPDATE:
  -- PostgreSQL also applies the UPDATE USING policy to row-locking selects.
  perform set_config('editalradar.official_import_write', 'remediation', true);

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


  if v_question.source_document_sha256 is distinct from v_import.source_document_sha256
     or v_question.source_page is distinct from v_import.source_page
     or v_question.source_question_number is distinct from v_import.source_question_number
     or v_question.board is distinct from v_import.board
     or v_question.exam_name is distinct from v_import.exam_name
     or v_question.exam_year is distinct from v_import.exam_year
     or v_question.source_url is distinct from v_import.exam_pdf_url
     or v_question.source_fingerprint is distinct from v_import.fingerprint then
    raise exception 'A questão vinculada não corresponde à identidade documental completa da importação.'
      using errcode = '23514';
  end if;

  v_original_extraction_fingerprint := coalesce(
    v_import.auto_validation_evidence ->> 'originalExtractionFingerprint',
    v_import.fingerprint
  );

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
     or position(
       '[GABARITO_FINAL_SHA256:' || v_import.gabarito_document_sha256 || ']'
       in p_review_notes
     ) = 0
     or position(
       '[GABARITO_FINAL_ANSWER:' || v_answer || ']'
       in p_review_notes
     ) = 0
     or not exists (
       select 1
         from jsonb_array_elements(p_options) option_row(value)
        where lower(coalesce(option_row.value ->> 'id', '')) = v_answer
     ) then
    raise exception 'A resposta precisa estar vinculada à conferência humana do gabarito definitivo e a uma alternativa.'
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

  if jsonb_typeof(v_import.auto_validation_evidence -> 'proofQuestionPageImagePaths') = 'array' then
    select array_agg(distinct image_path order by image_path)
      into v_expected_image_paths
      from jsonb_array_elements_text(
        v_import.auto_validation_evidence -> 'proofQuestionPageImagePaths'
      ) as stored(image_path)
     where image_path is not null;
  else
    v_expected_image_paths := array_remove(
      array[v_import.source_page_image_path], null
    );
  end if;

  if coalesce(cardinality(v_expected_image_paths), 0) < 1
     or coalesce(cardinality(v_expected_image_paths), 0)
        <> coalesce(cardinality(p_source_page_image_paths), 0)
     or exists (
       select 1
         from unnest(v_expected_image_paths) as stored(path)
        where not (stored.path = any(p_source_page_image_paths))
     )
     or exists (
       select 1
         from unnest(p_source_page_image_paths) as requested(path)
        where not (requested.path = any(v_expected_image_paths))
     ) then
    raise exception 'O conjunto de imagens deve corresponder exatamente às páginas arquivadas na importação original.'
      using errcode = '22023';
  end if;

  if p_source_page_image_paths is null
     or coalesce(array_length(p_source_page_image_paths, 1), 0) < 1
     or p_source_page_image_paths[1] is distinct from (
       v_import.source_document_sha256 || '/page-' ||
       lpad(v_import.source_page::text, 4, '0') || '.jpg'
     )
     or cardinality(p_source_page_image_paths) <>
        (select count(distinct requested.path)
           from unnest(p_source_page_image_paths) as requested(path))
     or exists (
       select 1
         from unnest(p_source_page_image_paths) as requested(path)
        where requested.path is null
           or requested.path !~ (
             '^' || v_import.source_document_sha256 || '/page-[0-9]{4}[.]jpg$'
           )
     ) then
    raise exception 'As imagens devem pertencer ao PDF de origem; a primeira deve ser a página principal da questão e todas as páginas devem ser distintas.'
      using errcode = '22023';
  end if;

  select count(*)
    into v_image_count
    from unnest(p_source_page_image_paths) as requested(path)
    join storage.objects object_row
      on object_row.bucket_id = 'official-exam-question-images'
     and object_row.name = requested.path;

  if v_image_count <> cardinality(p_source_page_image_paths) then
    raise exception 'Uma ou mais imagens do PDF de origem não existem no bucket oficial privado.'
      using errcode = '22023';
  end if;

  v_fingerprint := public.fingerprint_official_exam_question(p_prompt, p_options);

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
    'answer_key_source_url', v_import.gabarito_source_url,
    'answer_key_document_sha256', v_import.gabarito_document_sha256,
    'answer_key_reviewed_answer', v_answer,
    'fingerprint', v_fingerprint,
    'original_extraction_fingerprint', v_original_extraction_fingerprint,
    'source_page_image_paths', to_jsonb(p_source_page_image_paths),
    'primary_source_page', v_import.source_page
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
         created_by = coalesce(created_by, auth.uid()),
         auto_validation_evidence = jsonb_set(
           jsonb_set(
             jsonb_set(
               jsonb_set(
                 coalesce(auto_validation_evidence, '{}'::jsonb),
                 '{proofQuestionPageImagePaths}',
                 to_jsonb(p_source_page_image_paths),
                 true
               ),
               '{originalExtractionFingerprint}',
               to_jsonb(v_original_extraction_fingerprint),
               true
             ),
             '{correctedFingerprint}',
             to_jsonb(v_fingerprint),
             true
           ),
           '{remediationAuditId}',
           to_jsonb(v_audit_id),
           true
         ),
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
  perform set_config('editalradar.official_import_write', '', true);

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

-- Immutable second-stage human approvals. The exact JSON text is stored
-- alongside its digest so publication can verify exactly what the administrator approved.
create table if not exists public.study_exam_question_import_approval_events (
  id bigint generated always as identity primary key,
  import_id bigint not null references public.study_exam_question_imports(id) on delete restrict,
  question_id bigint references public.study_questions(id) on delete restrict,
  remediation_audit_id bigint references public.study_exam_question_import_remediation_audit(id) on delete restrict,
  supersedes_event_id bigint references public.study_exam_question_import_approval_events(id) on delete restrict,
  actor_id uuid not null,
  source_document_sha256 text not null check (source_document_sha256 ~ '^[0-9a-f]{64}$'),
  source_page integer not null,
  source_question_number integer not null,
  board text not null,
  exam_name text not null,
  exam_year integer not null,
  answer_key_source_url text not null,
  answer_key_document_sha256 text not null check (answer_key_document_sha256 ~ '^[0-9a-f]{64}$'),
  original_extraction_fingerprint text not null check (original_extraction_fingerprint ~ '^[0-9a-f]{64}$'),
  corrected_fingerprint text not null check (corrected_fingerprint ~ '^[0-9a-f]{64}$'),
  content_json text not null,
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  content_payload jsonb not null,
  review_notes text not null,
  created_at timestamptz not null default now()
);

create index if not exists study_exam_import_approval_events_latest_idx
  on public.study_exam_question_import_approval_events(import_id, id desc);

alter table public.study_exam_question_import_approval_events enable row level security;
drop policy if exists study_exam_import_approval_events_admin_read
  on public.study_exam_question_import_approval_events;
create policy study_exam_import_approval_events_admin_read
  on public.study_exam_question_import_approval_events
  for select to authenticated
  using (coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin');
drop policy if exists study_exam_import_approval_events_admin_insert
  on public.study_exam_question_import_approval_events;
create policy study_exam_import_approval_events_admin_insert
  on public.study_exam_question_import_approval_events
  for insert to authenticated
  with check (
    coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin'
    and actor_id = (select auth.uid())
  );
revoke all on public.study_exam_question_import_approval_events from public, anon, authenticated;
grant select, insert on public.study_exam_question_import_approval_events to authenticated, service_role;
grant usage, select on sequence public.study_exam_question_import_approval_events_id_seq
to authenticated, service_role;

create table if not exists public.study_exam_question_import_approval_consumptions (
  approval_event_id bigint primary key references public.study_exam_question_import_approval_events(id) on delete restrict,
  import_id bigint not null references public.study_exam_question_imports(id) on delete restrict,
  question_id bigint not null references public.study_questions(id) on delete restrict,
  run_id uuid not null references public.study_exam_ingestion_runs(id) on delete restrict,
  consumed_at timestamptz not null default now()
);
alter table public.study_exam_question_import_approval_consumptions enable row level security;
revoke all on public.study_exam_question_import_approval_consumptions from public, anon, authenticated;
grant select, insert on public.study_exam_question_import_approval_consumptions to service_role;
grant select on public.study_exam_question_import_approval_consumptions to authenticated;
drop policy if exists "Admins can inspect approval consumptions"
  on public.study_exam_question_import_approval_consumptions;
create policy "Admins can inspect approval consumptions"
  on public.study_exam_question_import_approval_consumptions
  for select to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

drop trigger if exists study_exam_approval_events_immutable
  on public.study_exam_question_import_approval_events;
create trigger study_exam_approval_events_immutable
  before update or delete on public.study_exam_question_import_approval_events
  for each row execute function public.prevent_study_exam_remediation_audit_mutation();
drop trigger if exists study_exam_approval_consumptions_immutable
  on public.study_exam_question_import_approval_consumptions;
create trigger study_exam_approval_consumptions_immutable
  before update or delete on public.study_exam_question_import_approval_consumptions
  for each row execute function public.prevent_study_exam_remediation_audit_mutation();

-- Requeue only legacy human-review metadata. `reviewed_at` is also populated
-- by automated validation; preserve it whenever `auto_reviewed_at` is present.
-- Kept in a helper so the migration behavior can be exercised with a transaction-local fixture.
-- helper so the migration behavior can be exercised with a transaction-local fixture.
create or replace function public.requeue_legacy_study_exam_question_import_reviews()
returns integer
language plpgsql
security invoker
set search_path = pg_catalog, public
as $legacy_requeue$
declare
  v_requeued integer;
begin
  update public.study_questions question
     set review_status = 'manual_review',
         reviewed_at = null,
         updated_at = now()
    from public.study_exam_question_imports import_row
   where question.id = import_row.published_question_id
     and question.origin = 'exam_import'
     and question.published is false
     and import_row.status in ('pending', 'quarantined')
     and (
        import_row.reviewed_by is not null
        or (import_row.reviewed_at is not null and import_row.auto_reviewed_at is null)
      )
     and not exists (
       select 1
         from public.study_exam_question_import_approval_events event
        where event.import_id = import_row.id
     );

  update public.study_exam_question_imports import_row
     set reviewed_by = null,
         reviewed_at = null,
         review_notes = left(
           concat_ws(E'\\n',
             nullif(import_row.review_notes, ''),
             'REVISÃO LEGADA REENCAMINHADA PARA NOVA APROVAÇÃO APPEND-ONLY · revisor=' ||
               coalesce(import_row.reviewed_by::text, 'não registrado') ||
               ' · revisão=' || coalesce(import_row.reviewed_at::text, 'não registrada')
           ),
           4000
         ),
         auto_validation_evidence =
           coalesce(import_row.auto_validation_evidence, '{}'::jsonb) - 'approvalEventId',
         updated_at = now()
   where import_row.status in ('pending', 'quarantined')
     and (
        import_row.reviewed_by is not null
        or (import_row.reviewed_at is not null and import_row.auto_reviewed_at is null)
      )
     and not exists (
       select 1
         from public.study_exam_question_import_approval_events event
        where event.import_id = import_row.id
     );

  get diagnostics v_requeued = row_count;
  return v_requeued;
end;
$legacy_requeue$;

revoke all on function public.requeue_legacy_study_exam_question_import_reviews()
from public, anon, authenticated;

select public.requeue_legacy_study_exam_question_import_reviews();

comment on table public.study_exam_question_import_approval_events is
'Append-only exact-content human approvals for official exam question imports.';
comment on table public.study_exam_question_import_approval_consumptions is
'Append-only one-time consumption records for approved official exam questions.';

-- The second administrative review records an immutable event. It does not publish.
create or replace function public.approve_study_exam_question_import(
  p_import_id bigint,
  p_content_json text,
  p_content_sha256 text,
  p_review_notes text
)
returns bigint
language plpgsql
security invoker
set search_path = pg_catalog, public, auth, extensions
as $approval$
declare
  v_import public.study_exam_question_imports%rowtype;
  v_question public.study_questions%rowtype;
  v_payload jsonb;
  v_original_fingerprint text;
  v_corrected_fingerprint text;
  v_answer text;
  v_audit_id bigint;
  v_previous_event_id bigint;
  v_event_id bigint;
  v_existing_event public.study_exam_question_import_approval_events%rowtype;
  v_now timestamptz := now();
begin
  if auth.uid() is null
     or coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin' then
    raise exception 'Apenas administradores podem aprovar importações oficiais.'
      using errcode = '42501';
  end if;

  if p_content_json is null or char_length(p_content_json) < 20
     or char_length(p_content_json) > 25000
     or p_review_notes is null
     or char_length(btrim(p_review_notes)) < 80
     or char_length(p_review_notes) > 3800
     or coalesce(p_content_sha256, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'Payload, digest ou justificativa da aprovação inválidos.'
      using errcode = '22023';
  end if;

  if encode(extensions.digest(convert_to(p_content_json, 'UTF8'), 'sha256'), 'hex')
       is distinct from lower(p_content_sha256) then
    raise exception 'O digest não corresponde ao conteúdo exato da aprovação.'
      using errcode = '22023';
  end if;

  begin
    v_payload := p_content_json::jsonb;
  exception when others then
    raise exception 'O conteúdo da aprovação não é JSON válido.'
      using errcode = '22023';
  end;

  if jsonb_typeof(v_payload) is distinct from 'object'
     or jsonb_typeof(v_payload -> 'options') is distinct from 'array' then
    raise exception 'O payload de aprovação precisa ser um objeto com alternativas em lista.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(v_payload -> 'options') not between 2 and 6
     or char_length(btrim(coalesce(v_payload ->> 'prompt', ''))) < 20
     or char_length(coalesce(v_payload ->> 'prompt', '')) > 5000
     or char_length(coalesce(v_payload ->> 'explanation', '')) > 5000 then
    raise exception 'Enunciado, alternativas ou explicação fora dos limites.'
      using errcode = '22023';
  end if;

  if (
    select count(distinct lower(coalesce(opt.value ->> 'id', '')))
    from jsonb_array_elements(v_payload -> 'options') opt(value)
  ) <> jsonb_array_length(v_payload -> 'options')
  or exists (
    select 1 from jsonb_array_elements(v_payload -> 'options') opt(value)
    where coalesce(opt.value ->> 'id', '') = ''
       or char_length(btrim(coalesce(opt.value ->> 'text', ''))) < 2
  ) then
    raise exception 'As alternativas precisam ter identificadores únicos e texto válido.'
      using errcode = '22023';
  end if;

  select *
    into v_import
    from public.study_exam_question_imports
   where id = p_import_id and status = 'pending'
   for update;
  if not found then
    raise exception 'Importação inexistente ou fora da fila pendente.'
      using errcode = 'P0002';
  end if;

  if v_import.rights_basis <> 'official_publication'
     or v_import.official_release_verified is not true
     or v_import.source_url !~ '^https://'
     or v_import.exam_pdf_url !~ '^https://'
     or v_import.gabarito_source_url !~ '^https://'
     or v_import.source_document_sha256 !~ '^[0-9a-f]{64}$'
     or v_import.gabarito_document_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'A proveniência oficial e os hashes da prova e do gabarito são obrigatórios.'
      using errcode = '22023';
  end if;

  v_original_fingerprint := coalesce(
    v_import.auto_validation_evidence ->> 'originalExtractionFingerprint',
    v_import.fingerprint
  );
  v_corrected_fingerprint := public.fingerprint_official_exam_question(
    v_payload ->> 'prompt',
    v_payload -> 'options'
  );
  v_answer := lower(btrim(coalesce(v_payload ->> 'answer', '')));

  if v_payload ->> 'sourceDocumentSha256' is distinct from v_import.source_document_sha256
     or (v_payload ->> 'sourcePage')::integer is distinct from v_import.source_page
     or (v_payload ->> 'sourceQuestionNumber')::integer is distinct from v_import.source_question_number
     or v_payload ->> 'board' is distinct from v_import.board
     or v_payload ->> 'examName' is distinct from v_import.exam_name
     or (v_payload ->> 'examYear')::integer is distinct from v_import.exam_year
     or v_payload ->> 'answerKeyUrl' is distinct from v_import.gabarito_source_url
     or v_payload ->> 'answerKeySha256' is distinct from v_import.gabarito_document_sha256
     or v_payload ->> 'originalExtractionFingerprint' is distinct from v_original_fingerprint
     or v_payload ->> 'correctedFingerprint' is distinct from v_corrected_fingerprint
     or not exists (
       select 1 from jsonb_array_elements(v_payload -> 'options') opt(value)
       where lower(coalesce(opt.value ->> 'id', '')) = v_answer
     ) then
    raise exception 'A aprovação não corresponde à identidade documental, fingerprint ou gabarito do manifesto.'
      using errcode = '23514';
  end if;

  if v_import.published_question_id is not null then
    -- Activate the scoped admin write context before FOR UPDATE so the
    -- UPDATE USING policy does not hide this official row from the lock.
    perform set_config('editalradar.official_import_write', 'approval', true);
    select * into v_question
      from public.study_questions
     where id = v_import.published_question_id
     for update;
    if not found
       or v_question.origin <> 'exam_import'
       or v_question.source_document_sha256 is distinct from v_import.source_document_sha256
       or v_question.source_page is distinct from v_import.source_page
       or v_question.source_question_number is distinct from v_import.source_question_number
       or v_question.board is distinct from v_import.board
       or v_question.exam_name is distinct from v_import.exam_name
       or v_question.exam_year is distinct from v_import.exam_year
       or v_question.source_url is distinct from v_import.exam_pdf_url
       or v_question.published is distinct from false
       or v_question.review_status is distinct from 'manual_review' then
      raise exception 'A questão vinculada não corresponde à importação aprovada.'
        using errcode = '23514';
    end if;
  end if;

  v_audit_id := nullif(v_payload ->> 'remediationAuditId', '')::bigint;
  if (v_import.auto_validation_evidence ->> 'remediationAuditId') is not null
     and v_audit_id is distinct from (v_import.auto_validation_evidence ->> 'remediationAuditId')::bigint then
    raise exception 'A aprovação não referencia o snapshot de remediação vigente.'
      using errcode = '23514';
  end if;
  if v_audit_id is not null and not exists (
    select 1
      from public.study_exam_question_import_remediation_audit audit
     where audit.id = v_audit_id
       and audit.import_id = v_import.id
       and audit.question_id = v_import.published_question_id
  ) then
    raise exception 'O snapshot de remediação não pertence à importação e questão vinculadas.'
      using errcode = '23514';
  end if;

  select id into v_previous_event_id
    from public.study_exam_question_import_approval_events
   where import_id = v_import.id
   order by id desc
   limit 1;

  select * into v_existing_event
    from public.study_exam_question_import_approval_events
   where import_id = v_import.id
     and actor_id = auth.uid()
     and content_sha256 = lower(p_content_sha256)
   order by id desc
   limit 1;

  if found and v_existing_event.id = v_previous_event_id then
    if exists (
      select 1 from public.study_exam_question_import_approval_consumptions consumed
      where consumed.approval_event_id = v_existing_event.id
    ) then
      raise exception 'Esta aprovação já foi consumida pela publicação.'
        using errcode = '55000';
    end if;
    v_event_id := v_existing_event.id;
  else
    -- A prior same-content event may be stale if another reviewer appended a
    -- newer event. Append a new superseding event instead of reactivating history.
    insert into public.study_exam_question_import_approval_events (
      import_id, question_id, remediation_audit_id, supersedes_event_id,
      actor_id, source_document_sha256, source_page, source_question_number,
      board, exam_name, exam_year, answer_key_source_url, answer_key_document_sha256,
      original_extraction_fingerprint, corrected_fingerprint,
      content_json, content_sha256, content_payload, review_notes, created_at
    ) values (
      v_import.id, v_import.published_question_id, v_audit_id, v_previous_event_id,
      auth.uid(), v_import.source_document_sha256, v_import.source_page,
      v_import.source_question_number, v_import.board, v_import.exam_name,
      v_import.exam_year, v_import.gabarito_source_url, v_import.gabarito_document_sha256,
      v_original_fingerprint, v_corrected_fingerprint,
      p_content_json, lower(p_content_sha256), v_payload, btrim(p_review_notes), v_now
    )
    returning id into v_event_id;
  end if;

  if v_question.id is not null then
    if exists (
      select 1
        from public.study_questions other
       where other.id <> v_question.id
         and other.origin = 'exam_import'
         and other.source_fingerprint = v_corrected_fingerprint
    ) then
      raise exception 'A fingerprint corrigida já pertence a outra questão oficial.'
        using errcode = '23505';
    end if;

    update public.study_questions
       set prompt = v_payload ->> 'prompt',
           options = v_payload -> 'options',
           source_fingerprint = v_corrected_fingerprint,
           updated_at = v_now
     where id = v_question.id;
    if not found then
      raise exception 'A questão vinculada deixou de existir durante a aprovação.'
        using errcode = '23503';
    end if;
    perform set_config('editalradar.official_import_write', '', true);
  end if;

  update public.study_exam_question_imports
     set prompt = v_payload ->> 'prompt',
         options = v_payload -> 'options',
         suggested_answer = v_answer,
         fingerprint = v_corrected_fingerprint,
         rights_review_status = 'accepted',
         created_by = coalesce(created_by, auth.uid()),
         reviewed_by = auth.uid(),
         reviewed_at = v_now,
         review_notes = left(btrim(p_review_notes), 4000),
         auto_validation_evidence = jsonb_set(
           jsonb_set(
             jsonb_set(
               coalesce(auto_validation_evidence, '{}'::jsonb),
               '{originalExtractionFingerprint}',
               to_jsonb(v_original_fingerprint),
               true
             ),
             '{correctedFingerprint}',
             to_jsonb(v_corrected_fingerprint),
             true
           ),
           '{approvalEventId}',
           to_jsonb(v_event_id),
           true
         ),
         updated_at = v_now
   where id = v_import.id;

  return v_event_id;
end;
$approval$;

revoke all on function public.approve_study_exam_question_import(bigint,text,text,text)
from public, anon;
grant execute on function public.approve_study_exam_question_import(bigint,text,text,text)
to authenticated;

-- Publication is still server-only. A human-approved import must present the
-- immutable approval event; an automatic import must satisfy the prior machine gates.
create or replace function public.publish_study_exam_question_import_automated(
  p_import_id bigint,
  p_answer text,
  p_explanation text default '',
  p_run_id uuid default null
)
returns bigint
language plpgsql
security invoker
set search_path = pg_catalog, public, auth, extensions
as $publish$
declare
  v_import public.study_exam_question_imports%rowtype;
  v_question public.study_questions%rowtype;
  v_event public.study_exam_question_import_approval_events%rowtype;
  v_payload jsonb;
  v_question_id bigint;
  v_now timestamptz := now();
  v_answer text := lower(btrim(coalesce(p_answer, '')));
  v_explanation text := coalesce(p_explanation, '');
  v_human_approval boolean;
  v_original_fingerprint text;
  v_corrected_fingerprint text;
  v_evidence jsonb;
  v_consumption public.study_exam_question_import_approval_consumptions%rowtype;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'Somente a automação de servidor pode publicar questões oficiais.'
      using errcode = '42501';
  end if;
  if p_run_id is null then
    raise exception 'A execução de auditoria é obrigatória para publicação.'
      using errcode = '22023';
  end if;

  select * into v_import
    from public.study_exam_question_imports
   where id = p_import_id
   for update;
  if not found then
    raise exception 'Importação inexistente.'
      using errcode = 'P0002';
  end if;

  -- Idempotent retry after a successful transaction: only the run that consumed
  -- the event (or the original automated run) can receive the same question id.
  if v_import.status = 'published' then
    if v_import.published_question_id is not null
       and (
         exists (
           select 1
             from public.study_exam_question_import_approval_consumptions consumed
            where consumed.import_id = v_import.id
              and consumed.question_id = v_import.published_question_id
              and consumed.run_id = p_run_id
         )
         or (
           v_import.reviewed_by is null
           and v_import.automation_run_id = p_run_id
           and v_import.auto_validation_evidence #>> '{publication,runId}' = p_run_id::text
         )
       ) then
      return v_import.published_question_id;
    end if;
    raise exception 'Importação já publicada por outra execução.'
      using errcode = '55000';
  end if;

  if v_import.status <> 'pending'
     or v_import.automation_run_id is distinct from p_run_id
     or not exists (
       select 1 from public.study_exam_ingestion_runs run
        where run.id = p_run_id and run.mode = 'publish' and run.status = 'running'
     ) then
    raise exception 'A importação não está pendente na execução de publicação indicada.'
      using errcode = '22023';
  end if;

  if v_import.rights_basis <> 'official_publication'
     or v_import.official_release_verified is not true
     or v_import.rights_review_status <> 'accepted'
     or v_import.source_url !~ '^https://'
     or v_import.exam_pdf_url !~ '^https://'
     or v_import.gabarito_source_url !~ '^https://'
     or v_import.source_document_sha256 !~ '^[0-9a-f]{64}$'
     or v_import.gabarito_document_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'Proveniência oficial, direitos e hashes da prova/gabarito são obrigatórios.'
      using errcode = '22023';
  end if;

  v_human_approval := v_import.reviewed_by is not null;
  v_evidence := coalesce(v_import.auto_validation_evidence, '{}'::jsonb);
  v_original_fingerprint := coalesce(
    v_evidence ->> 'originalExtractionFingerprint',
    v_import.fingerprint
  );
  v_corrected_fingerprint := public.fingerprint_official_exam_question(
    v_import.prompt,
    v_import.options
  );

  if v_corrected_fingerprint is distinct from v_import.fingerprint then
    raise exception 'A fingerprint atual do manifesto não corresponde ao enunciado e alternativas.'
      using errcode = '23514';
  end if;

  if v_human_approval then
    select * into v_event
      from public.study_exam_question_import_approval_events event
     where event.id = nullif(v_evidence ->> 'approvalEventId', '')::bigint
       and event.import_id = v_import.id;

    if not found
       or v_event.actor_id is distinct from v_import.reviewed_by
       or v_event.source_document_sha256 is distinct from v_import.source_document_sha256
       or v_event.source_page is distinct from v_import.source_page
       or v_event.source_question_number is distinct from v_import.source_question_number
       or v_event.board is distinct from v_import.board
       or v_event.exam_name is distinct from v_import.exam_name
       or v_event.exam_year is distinct from v_import.exam_year
       or v_event.answer_key_source_url is distinct from v_import.gabarito_source_url
       or v_event.answer_key_document_sha256 is distinct from v_import.gabarito_document_sha256
       or v_event.original_extraction_fingerprint is distinct from v_original_fingerprint
       or v_event.corrected_fingerprint is distinct from v_corrected_fingerprint
       or v_event.remediation_audit_id is distinct from
            nullif(v_evidence ->> 'remediationAuditId', '')::bigint
       or v_event.content_sha256 is distinct from encode(
            extensions.digest(convert_to(v_event.content_json, 'UTF8'), 'sha256'),
            'hex'
          )
       or v_event.content_payload is distinct from v_event.content_json::jsonb
       or v_event.content_payload ->> 'prompt' is distinct from v_import.prompt
       or v_event.content_payload -> 'options' is distinct from v_import.options
       or lower(v_event.content_payload ->> 'answer') is distinct from lower(v_import.suggested_answer)
       or v_event.content_payload ->> 'answerKeyUrl' is distinct from v_import.gabarito_source_url
       or v_event.content_payload ->> 'answerKeySha256' is distinct from v_import.gabarito_document_sha256 then
      raise exception 'O evento append-only de aprovação humana não corresponde ao conteúdo atual.'
        using errcode = '23514';
    end if;

    if exists (
      select 1
        from public.study_exam_question_import_approval_events newer
       where newer.import_id = v_import.id
         and newer.id > v_event.id
    ) then
      raise exception 'Existe uma aprovação mais recente; esta atestação não pode ser consumida.'
        using errcode = '55000';
    end if;

    v_payload := v_event.content_payload;
    v_answer := lower(btrim(v_payload ->> 'answer'));
    v_explanation := coalesce(v_payload ->> 'explanation', v_explanation);
    if v_answer is distinct from lower(btrim(coalesce(p_answer, ''))) then
      raise exception 'A resposta fornecida pela automação diverge do gabarito aprovado pelo administrador.'
        using errcode = '23514';
    end if;
  else
    if v_import.auto_validation_score is distinct from 100
       or v_import.auto_reviewed_at is null
       or v_import.auto_validation_evidence is null then
      raise exception 'A questão não passou por todos os gates automáticos.'
        using errcode = '22023';
    end if;
    v_evidence := v_import.auto_validation_evidence -> 'checks';
    if coalesce(v_evidence ->> 'completePrompt', 'false') <> 'true'
       or coalesce(v_evidence ->> 'optionsValid', 'false') <> 'true'
       or coalesce(v_evidence ->> 'answerKeyMatches', 'false') <> 'true'
       or coalesce(v_evidence ->> 'parserTextOnly', 'false') <> 'true'
       or coalesce(v_evidence ->> 'textSpacingValid', 'false') <> 'true'
       or coalesce(v_evidence ->> 'noVisualDependency', 'false') <> 'true'
       or coalesce(v_import.auto_validation_evidence ->> 'answerKeyType', '') <> 'official_final'
       or coalesce(v_import.auto_validation_evidence ->> 'sourceHostValidated', 'false') <> 'true'
       or v_import.auto_validation_evidence ->> 'proofUrl' is distinct from v_import.exam_pdf_url
       or v_import.auto_validation_evidence ->> 'answerKeyUrl' is distinct from v_import.gabarito_source_url
       or v_import.auto_validation_evidence ->> 'proofSha256' is distinct from v_import.source_document_sha256
       or v_import.auto_validation_evidence ->> 'answerKeySha256' is distinct from v_import.gabarito_document_sha256
       or coalesce((v_import.auto_validation_evidence ->> 'gabaritoCoverage')::numeric, 0) < 1.0 then
      raise exception 'Evidências automáticas incompletas ou inconsistentes.'
        using errcode = '22023';
    end if;
    if lower(coalesce(v_import.suggested_answer, '')) <> v_answer then
      raise exception 'A resposta não corresponde à extração do gabarito oficial validado.'
        using errcode = '22023';
    end if;
  end if;

  if v_answer = ''
     or not exists (
       select 1
         from jsonb_array_elements(v_import.options) opt(value)
        where lower(coalesce(opt.value ->> 'id', '')) = v_answer
     )
     or char_length(v_explanation) > 5000 then
    raise exception 'Gabarito ou explicação da publicação inválidos.'
      using errcode = '22023';
  end if;

  -- An explicit link is authoritative. Never silently update another question.
  if v_import.published_question_id is not null then
    select * into v_question
      from public.study_questions
     where id = v_import.published_question_id
     for update;
    if not found then
      raise exception 'A questão indicada por published_question_id não existe.'
        using errcode = '23503';
    end if;
  else
    select * into v_question
      from public.study_questions
     where origin = 'exam_import'
       and source_document_sha256 = v_import.source_document_sha256
       and source_page = v_import.source_page
       and source_question_number = v_import.source_question_number
     for update;
    if not found then
      v_question.id := null;
    end if;
  end if;

  if v_question.id is not null then
    if v_question.origin <> 'exam_import'
       or v_question.source_document_sha256 is distinct from v_import.source_document_sha256
       or v_question.source_page is distinct from v_import.source_page
       or v_question.source_question_number is distinct from v_import.source_question_number
       or v_question.board is distinct from v_import.board
       or v_question.exam_name is distinct from v_import.exam_name
       or v_question.exam_year is distinct from v_import.exam_year
       or v_question.source_url is distinct from v_import.exam_pdf_url
       or v_question.source_fingerprint is null
       or v_question.source_fingerprint not in (v_original_fingerprint, v_corrected_fingerprint) then
      raise exception 'A questão existente não corresponde integralmente à identidade documental da importação.'
        using errcode = '23514';
    end if;
    if v_question.published is true then
      raise exception 'A questão de origem já está publicada; reconcilie o vínculo antes de tentar publicar novamente.'
        using errcode = '55000';
    end if;
    if v_question.review_status <> 'manual_review' then
      raise exception 'A questão vinculada não está na fila de revisão manual.'
        using errcode = '55000';
    end if;
  end if;

  if exists (
    select 1
      from public.study_questions other
     where other.origin = 'exam_import'
       and other.source_fingerprint = v_corrected_fingerprint
       and (v_question.id is null or other.id <> v_question.id)
  ) then
    raise exception 'A fingerprint corrigida já pertence a outra questão oficial.'
      using errcode = '23505';
  end if;

  if v_question.id is null then
    insert into public.study_questions (
      exam_name, exam_year, board, discipline, topic, difficulty,
      prompt, options, source_url, rights_holder, license_status,
      license_proof_url, source_license, source_attribution, rights_basis,
      source_document_sha256, source_page, source_question_number, source_fingerprint,
      source_page_image_path, origin, review_status, reviewed_at, published, created_by
    ) values (
      v_import.exam_name, v_import.exam_year, v_import.board, v_import.discipline,
      v_import.topic, v_import.difficulty, v_import.prompt, v_import.options,
      v_import.exam_pdf_url, coalesce(nullif(btrim(v_import.rights_holder), ''), v_import.board),
      'official_publication', v_import.license_proof_url, v_import.source_license,
      v_import.source_attribution, 'official_publication',
      v_import.source_document_sha256, v_import.source_page, v_import.source_question_number,
      v_corrected_fingerprint, v_import.source_page_image_path, 'exam_import',
      case when v_human_approval then 'admin_approved' else 'auto_approved' end,
      case when v_human_approval then v_event.created_at else v_now end,
      true, null
    )
    returning id into v_question_id;
  else
    update public.study_questions
       set exam_name = v_import.exam_name,
           exam_year = v_import.exam_year,
           board = v_import.board,
           discipline = v_import.discipline,
           topic = v_import.topic,
           difficulty = v_import.difficulty,
           prompt = v_import.prompt,
           options = v_import.options,
           source_url = v_import.exam_pdf_url,
           rights_holder = coalesce(nullif(btrim(v_import.rights_holder), ''), v_import.board),
           license_status = 'official_publication',
           license_proof_url = v_import.license_proof_url,
           source_license = v_import.source_license,
           source_attribution = v_import.source_attribution,
           rights_basis = 'official_publication',
           source_document_sha256 = v_import.source_document_sha256,
           source_page = v_import.source_page,
           source_question_number = v_import.source_question_number,
           source_fingerprint = v_corrected_fingerprint,
           source_page_image_path = v_import.source_page_image_path,
           review_status = case when v_human_approval then 'admin_approved' else 'auto_approved' end,
           reviewed_at = case when v_human_approval then v_event.created_at else v_now end,
           published = true,
           updated_at = v_now
     where id = v_question.id
     returning id into v_question_id;
  end if;

  if v_human_approval then
    insert into public.study_exam_question_import_approval_consumptions(
      approval_event_id, import_id, question_id, run_id
    ) values (v_event.id, v_import.id, v_question_id, p_run_id)
    on conflict (approval_event_id) do nothing;
    select * into v_consumption
      from public.study_exam_question_import_approval_consumptions
     where approval_event_id = v_event.id;
    if v_consumption.import_id is distinct from v_import.id
       or v_consumption.question_id is distinct from v_question_id
       or v_consumption.run_id is distinct from p_run_id then
      raise exception 'O evento de aprovação já foi consumido por outra publicação.'
        using errcode = '55000';
    end if;
  end if;

  update public.study_question_answers
     set answer = v_answer,
         explanation = coalesce(
           nullif(btrim(v_explanation), ''),
           'Gabarito definitivo publicado pela banca: ' || v_import.gabarito_source_url
         ),
         updated_at = v_now
   where question_id = v_question_id;
  if not found then
    insert into public.study_question_answers (
      question_id, answer, explanation, created_by
    ) values (
      v_question_id, v_answer,
      coalesce(nullif(btrim(v_explanation), ''),
        'Gabarito definitivo publicado pela banca: ' || v_import.gabarito_source_url),
      null
    );
  end if;

  update public.study_exam_question_imports
     set status = 'published',
         rights_review_status = 'accepted',
         reviewed_by = case when v_human_approval then v_event.actor_id else null end,
         reviewed_at = case when v_human_approval then v_event.created_at else v_now end,
         auto_reviewed_at = case when v_human_approval then null else v_now end,
         published_question_id = v_question_id,
         auto_validation_evidence = jsonb_set(
           coalesce(auto_validation_evidence, '{}'::jsonb),
           '{publication}',
           jsonb_build_object(
             'method', case when v_human_approval then 'human_review' else 'automatic_validation' end,
             'publishedAt', v_now,
             'runId', p_run_id,
             'sourceDocumentSha256', v_import.source_document_sha256,
             'approvalEventId', case when v_human_approval then v_event.id else null end,
             'contentSha256', case when v_human_approval then v_event.content_sha256 else v_corrected_fingerprint end
           ),
           true
         ),
         review_notes = left(
           case when v_human_approval
             then 'Publicada após aprovação humana append-only #' || v_event.id::text || '.'
             else 'Publicada após validação automática integral da prova e do gabarito oficial.'
           end,
           4000
         ),
         updated_at = v_now
   where id = v_import.id;

  return v_question_id;
end;
$publish$;

revoke all on function public.publish_study_exam_question_import_automated(bigint,text,text,uuid)
from public, anon, authenticated;
grant execute on function public.publish_study_exam_question_import_automated(bigint,text,text,uuid)
to service_role;

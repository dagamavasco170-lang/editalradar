-- Persistent, curated video lesson catalog and per-account progress.
create table if not exists public.video_lessons (
    id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{2,79}$'),
    title text not null check (char_length(btrim(title)) between 3 and 180),
    subject text not null check (char_length(btrim(subject)) between 2 and 100),
    topic text not null check (char_length(btrim(topic)) between 2 and 160),
    channel text not null check (char_length(btrim(channel)) between 2 and 160),
    video_id text not null unique check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
    description text not null default '' check (
        char_length(description) <= 1000
    ),
    source_url text generated always as (
        'https://www.youtube.com/watch?v=' || video_id
    ) stored,
    board text,
    exam_name text,
    published boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists video_lessons_published_subject_topic_idx
on public.video_lessons (subject, topic, channel)
where published = true;

alter table public.video_lessons enable row level security;
drop policy if exists video_lessons_select_published on public.video_lessons;
create policy video_lessons_select_published
on public.video_lessons for select to anon, authenticated
using (published = true);

revoke all on public.video_lessons from anon, authenticated;
grant select on public.video_lessons to anon, authenticated;

create table if not exists public.video_lesson_progress (
    user_id uuid not null references auth.users (id) on delete cascade,
    video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
    completed_at timestamptz,
    last_opened_at timestamptz,
    last_position_seconds integer not null default 0
    check (last_position_seconds between 0 and 86400),
    updated_at timestamptz not null default now(),
    primary key (user_id, video_id)
);

create index if not exists video_lesson_progress_user_recent_idx
on public.video_lesson_progress (user_id, last_opened_at desc nulls last);

alter table public.video_lesson_progress enable row level security;
drop policy if exists video_lesson_progress_select_own
on public.video_lesson_progress;
create policy video_lesson_progress_select_own
on public.video_lesson_progress for select to authenticated
using ((select auth.uid()) = user_id);
drop policy if exists video_lesson_progress_insert_own
on public.video_lesson_progress;
create policy video_lesson_progress_insert_own
on public.video_lesson_progress for insert to authenticated
with check ((select auth.uid()) = user_id);
drop policy if exists video_lesson_progress_update_own
on public.video_lesson_progress;
create policy video_lesson_progress_update_own
on public.video_lesson_progress for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
drop policy if exists video_lesson_progress_delete_own
on public.video_lesson_progress;
create policy video_lesson_progress_delete_own
on public.video_lesson_progress for delete to authenticated
using ((select auth.uid()) = user_id);

revoke all on public.video_lesson_progress from anon, authenticated;
grant select,
insert,
update,
delete on public.video_lesson_progress to authenticated;

insert into public.video_lessons
(id, title, subject, topic, channel, video_id, description, published)
values
(
    'portugues-classes-palavras',
    'Classes de palavras para concursos',
    'Língua Portuguesa',
    'Classes de palavras',
    'Gran Cursos Online',
    'jotiPMGFOqo',
    'Aula introdutória para reconhecer as classes gramaticais mais cobradas.',
    true
),
(
    'portugues-ortografia',
    'Ortografia e acentuação para concursos',
    'Língua Portuguesa',
    'Ortografia e acentuação',
    'Gran Cursos Online',
    'gqWbTbLPAqA',
    'Regras de grafia, acentuação e formação de palavras.',
    true
),
(
    'constitucional-controle',
    'Controle de constitucionalidade',
    'Direito Constitucional',
    'Controle de constitucionalidade',
    'Gran Cursos Online',
    't543rgjcTKY',
    'Aula de Direito Constitucional voltada à preparação para concursos.',
    true
),
(
    'administrativo-principios',
    'Introdução, fontes e princípios fundamentais',
    'Direito Administrativo',
    'Princípios da Administração Pública',
    'Gran Cursos Online',
    '0zfRw4BUZ64',
    'Conceitos iniciais e princípios expressos no artigo 37 da Constituição.',
    true
),
(
    'raciocinio-proposicoes',
    'Raciocinando com lógica: proposições simples',
    'Raciocínio lógico',
    'Proposições lógicas',
    'Gran Cursos Online',
    'I9wxbS6cf4U',
    'Introdução às proposições e ao raciocínio lógico para concursos.',
    true
),
(
    'informatica-cargos-fiscais',
    'Informática para concursos: quiz de revisão',
    'Informática',
    'Sistemas, Office, internet e segurança',
    'Gran Cursos Online',
    '9JWecADMoe0',
    'Quiz sobre informática cobrada em concursos.',
    true
)
on conflict (id) do update set
    title = excluded.title,
    subject = excluded.subject,
    topic = excluded.topic,
    channel = excluded.channel,
    video_id = excluded.video_id,
    description = excluded.description,
    published = excluded.published,
    updated_at = now();

create table if not exists public.video_lesson_search_limits (
    user_id uuid primary key references auth.users (id) on delete cascade,
    window_started_at timestamptz not null default now(),
    request_count integer not null default 0 check (request_count >= 0)
);
alter table public.video_lesson_search_limits enable row level security;
revoke all on public.video_lesson_search_limits from anon, authenticated;

create or replace function public.consume_video_lesson_search_quota()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    current_user_id uuid := (select auth.uid());
    current_count integer;
begin
    if current_user_id is null then
        return false;
    end if;

    insert into public.video_lesson_search_limits
        (user_id, window_started_at, request_count)
    values (current_user_id, now(), 1)
    on conflict (user_id) do update
    set
        window_started_at = case
            when public.video_lesson_search_limits.window_started_at
                < pg_catalog.now() - interval '1 hour'
            then pg_catalog.now()
            else public.video_lesson_search_limits.window_started_at
        end,
        request_count = case
            when public.video_lesson_search_limits.window_started_at
                < pg_catalog.now() - interval '1 hour'
            then 1
            else public.video_lesson_search_limits.request_count + 1
        end
    returning request_count
    into current_count;

    return current_count <= 20;
end;
$$;

revoke all on function public.consume_video_lesson_search_quota()
from public, anon;
grant execute on function public.consume_video_lesson_search_quota()
to authenticated;

begin;

select plan(8);

select has_table('public', 'video_lessons', 'catalog table exists');
select has_table('public', 'video_lesson_progress', 'progress table exists');
select ok((select relrowsecurity from pg_class where oid = 'public.video_lessons'::regclass), 'catalog has RLS enabled');
select ok((select relrowsecurity from pg_class where oid = 'public.video_lesson_progress'::regclass), 'progress has RLS enabled');
select ok(not has_table_privilege('anon', 'public.video_lesson_progress', 'select'), 'anonymous users cannot read progress');
select ok(has_table_privilege('authenticated', 'public.video_lesson_progress', 'select'), 'authenticated role has scoped progress select grant');
select is((select count(*)::integer from public.video_lessons where published), 6, 'six initial curated lessons are published');
select ok((select count(*) = 4 from pg_policies where schemaname='public' and tablename='video_lesson_progress'), 'progress has four owner policies');

select * from finish();
rollback;

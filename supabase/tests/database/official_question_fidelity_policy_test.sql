-- Database-level guard for the official-PDF-only question-bank policy.
begin;

select plan(4);

select throws_ok(
    $sql$
        insert into public.study_questions (
            discipline,
            topic,
            difficulty,
            board,
            exam_name,
            exam_year,
            prompt,
            options,
            explanation,
            source_url,
            rights_holder,
            license_status,
            published,
            origin,
            review_status
        )
        values (
            'Segurança',
            'Fidelidade PDF',
            'Fácil',
            'Fixture',
            'ER AI fidelity policy generated',
            2026,
            'Enunciado de fixture suficientemente longo para validar o bloqueio.',
            '["A","B"]'::jsonb,
            'Fixture explanation',
            'https://example.com/fixture',
            'Fixture',
            'original_content',
            true,
            'ai_generated',
            'auto_approved'
        )
    $sql$,
    '23514',
    'new row for relation "study_questions" violates check constraint "study_questions_ai_generated_unpublished_check"',
    'generic AI-generated questions cannot be inserted as published'
);

select lives_ok(
    $sql$
        insert into public.study_questions (
            discipline,
            topic,
            difficulty,
            board,
            exam_name,
            exam_year,
            prompt,
            options,
            explanation,
            source_url,
            rights_holder,
            license_status,
            published,
            origin,
            review_status
        )
        values (
            'Segurança',
            'Fidelidade PDF',
            'Fácil',
            'Fixture',
            'ER AI fidelity policy generated',
            2026,
            'Enunciado de fixture suficientemente longo para validar o bloqueio.',
            '["A","B"]'::jsonb,
            'Fixture explanation',
            'https://example.com/fixture',
            'Fixture',
            'original_content',
            false,
            'ai_generated',
            'manual_review'
        )
    $sql$,
    'unpublished AI-generated candidates remain storable for internal review'
);

select throws_ok(
    $sql$
        update public.study_questions
        set published = true
        where exam_name = 'ER AI fidelity policy generated'
    $sql$,
    '23514',
    'new row for relation "study_questions" violates check constraint "study_questions_ai_generated_unpublished_check"',
    'an unpublished AI-generated candidate cannot later be promoted directly to published'
);

select lives_ok(
    $sql$
        insert into public.study_questions (
            discipline,
            topic,
            difficulty,
            board,
            exam_name,
            exam_year,
            prompt,
            options,
            explanation,
            source_url,
            rights_holder,
            license_status,
            published,
            origin,
            review_status,
            rights_basis,
            source_document_sha256,
            source_page,
            source_question_number,
            source_fingerprint
        )
        values (
            'Segurança',
            'Prova oficial',
            'Fácil',
            'Fixture',
            'ER official PDF fidelity policy',
            2026,
            'Enunciado de prova oficial suficientemente longo para validar o fluxo.',
            '["A","B"]'::jsonb,
            'Gabarito na publicação oficial',
            'https://example.com/official.pdf',
            'Banca oficial',
            'official_publication',
            true,
            'exam_import',
            'admin_approved',
            'official_publication',
            '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
            1,
            1,
            'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789'
        )
    $sql$,
    'official exam-PDF imports remain eligible after explicit approval'
);

select finish();
rollback;

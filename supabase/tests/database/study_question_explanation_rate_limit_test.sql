begin;

select plan(13);

select ok(
    (
        select relrowsecurity
        from pg_class
        where
            oid
            = 'private.study_question_explanation_rate_limit_events'::regclass
    ),
    'explanation rate-limit event ledger has RLS enabled'
);

select ok(
    not has_table_privilege(
        'anon', 'private.study_question_explanation_rate_limit_events', 'SELECT'
    )
    and not has_table_privilege(
        'authenticated',
        'private.study_question_explanation_rate_limit_events',
        'SELECT'
    )
    and not has_table_privilege(
        'service_role',
        'private.study_question_explanation_rate_limit_events',
        'SELECT'
    ),
    'API roles cannot read the private event ledger directly'
);

select ok(
    not has_function_privilege(
        'anon',
        'public.consume_study_question_explanation_rate_limit('
        || 'uuid,integer,integer)',
        'EXECUTE'
    )
    and not has_function_privilege(
        'authenticated',
        'public.consume_study_question_explanation_rate_limit('
        || 'uuid,integer,integer)',
        'EXECUTE'
    ),
    'anonymous and authenticated roles cannot execute the limiter'
);

select ok(
    has_function_privilege(
        'service_role',
        'public.consume_study_question_explanation_rate_limit('
        || 'uuid,integer,integer)',
        'EXECUTE'
    ),
    'service role can execute the limiter'
);

select ok(
    (
        select prosecdef
        from pg_proc
        where
            oid
            = (
                'public.consume_study_question_explanation_rate_limit('
                || 'uuid,integer,integer)'
            )::regprocedure
    ),
    'limiter runs as SECURITY DEFINER'
);

select ok(
    (
        select proconfig @> array['search_path=""']::text []
        from pg_proc
        where
            oid = (
                'public.consume_study_question_explanation_rate_limit('
                || 'uuid,integer,integer)'
            )::regprocedure
    ),
    'limiter pins an empty search_path'
);

select ok(
    position(
        'pg_advisory_xact_lock'
        in pg_get_functiondef(
            (
                'public.consume_study_question_explanation_rate_limit('
                || 'uuid,integer,integer)'
            )::regprocedure
        )
    ) > 0,
    'limiter serializes concurrent requests for the same user across workers'
);

-- Repeated calls share the same database-backed counter. The ninth is rejected.
select is(
    (
        select count(*)::integer
        from generate_series(1, 8) as request_number
        where public.consume_study_question_explanation_rate_limit(
            '45600000-0000-4000-8000-000000000001'::uuid,
            8,
            60
        )
    ),
    8,
    'eight calls are accepted within the shared database window'
);

select ok(
    not public.consume_study_question_explanation_rate_limit(
        '45600000-0000-4000-8000-000000000001'::uuid, 8, 60
    ),
    'the ninth call is rejected with the shared counter'
);

select ok(
    public.consume_study_question_explanation_rate_limit(
        '45600000-0000-4000-8000-000000000002'::uuid,
        8,
        60
    ),
    'one user does not consume another user rate-limit budget'
);

delete from private.study_question_explanation_rate_limit_events
where user_id = '45600000-0000-4000-8000-000000000003'::uuid;

insert into private.study_question_explanation_rate_limit_events (
    user_id, created_at
)
values
(
    '45600000-0000-4000-8000-000000000003'::uuid,
    now() - interval '61 seconds'
);

select ok(
    public.consume_study_question_explanation_rate_limit(
        '45600000-0000-4000-8000-000000000003'::uuid,
        8,
        60
    ),
    'an event outside the sliding window does not block a new request'
);

select is(
    (
        select count(*)::integer
        from private.study_question_explanation_rate_limit_events
        where
            user_id = '45600000-0000-4000-8000-000000000003'::uuid
            and created_at <= now() - interval '60 seconds'
    ),
    0,
    'expired events for the active user are removed'
);

select throws_ok(
    $statement$select public.consume_study_question_explanation_rate_limit(
        null, 8, 60
    )$statement$,
    '22023',
    'invalid study question explanation rate limit arguments',
    'null user identifiers fail closed'
);

select * from finish(); -- noqa: AM04
rollback;

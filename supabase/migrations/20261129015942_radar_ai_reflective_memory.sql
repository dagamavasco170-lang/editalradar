-- Radar AI: evidence-based belief revision and metadata-only continuous self-review.
-- No raw prompts, answers, learner identifiers, or student performance are stored here.

ALTER TABLE public.radar_ai_training_examples
  DROP CONSTRAINT IF EXISTS radar_ai_training_examples_task_check;
ALTER TABLE public.radar_ai_training_examples
  ADD CONSTRAINT radar_ai_training_examples_task_check
  CHECK (task IN (
    'tutor-explanation', 'question-analysis', 'error-diagnosis',
    'question-generation', 'study-planning', 'spacing-repair',
    'source-validation', 'evidence-evaluation', 'belief-revision',
    'failure-analysis'
  ));

CREATE TABLE IF NOT EXISTS public.radar_ai_beliefs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  belief_key text NOT NULL UNIQUE CHECK (char_length(btrim(belief_key)) BETWEEN 1 AND 180),
  claim text NOT NULL CHECK (char_length(btrim(claim)) BETWEEN 12 AND 4000),
  scope jsonb NOT NULL CHECK (jsonb_typeof(scope) = 'object'),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'contested', 'needs_review', 'superseded')),
  confidence numeric(5,4) NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  time_sensitive boolean NOT NULL DEFAULT false,
  last_verified_at timestamptz NOT NULL DEFAULT now(),
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS radar_ai_beliefs_status_subject_idx
  ON public.radar_ai_beliefs(status, (scope->>'subject'), (scope->>'jurisdiction'));

CREATE TABLE IF NOT EXISTS public.radar_ai_belief_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  belief_id uuid NOT NULL REFERENCES public.radar_ai_beliefs(id) ON DELETE RESTRICT,
  version integer NOT NULL CHECK (version >= 1),
  action text NOT NULL CHECK (action IN ('apply_new', 'reinforce', 'correct_previous', 'contest', 'needs_review', 'keep_current')),
  previous_claim text,
  next_claim text NOT NULL CHECK (char_length(btrim(next_claim)) BETWEEN 12 AND 4000),
  scope jsonb NOT NULL CHECK (jsonb_typeof(scope) = 'object'),
  decision_reasons text[] NOT NULL DEFAULT '{}',
  confidence numeric(5,4) CHECK (confidence IS NULL OR confidence BETWEEN 0 AND 1),
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence) = 'array'),
  assessments jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(assessments) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (belief_id, version)
);
CREATE INDEX IF NOT EXISTS radar_ai_belief_revisions_belief_created_idx
  ON public.radar_ai_belief_revisions(belief_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.radar_ai_operation_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operation_key text NOT NULL UNIQUE CHECK (char_length(btrim(operation_key)) BETWEEN 1 AND 180),
  task text NOT NULL CHECK (task IN (
    'question-generation', 'question-review', 'spacing-repair',
    'source-validation', 'evidence-evaluation', 'belief-revision',
    'failure-analysis', 'tutor-explanation', 'question-analysis',
    'error-diagnosis', 'study-planning', 'exam-analysis'
  )),
  component text NOT NULL CHECK (component ~ '^[A-Za-z][A-Za-z0-9_-]{1,59}$'),
  outcome text NOT NULL CHECK (outcome IN ('completed', 'partial', 'failed')),
  review_status text NOT NULL CHECK (review_status IN ('passed', 'needs_review', 'failed')),
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metrics) = 'object'),
  issue_codes text[] NOT NULL DEFAULT '{}',
  source_refs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(source_refs) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS radar_ai_operation_reviews_task_time_idx
  ON public.radar_ai_operation_reviews(task, created_at DESC);
CREATE INDEX IF NOT EXISTS radar_ai_operation_reviews_status_time_idx
  ON public.radar_ai_operation_reviews(review_status, created_at DESC);

ALTER TABLE public.radar_ai_beliefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.radar_ai_belief_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.radar_ai_operation_reviews ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.radar_ai_beliefs, public.radar_ai_belief_revisions, public.radar_ai_operation_reviews
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.radar_ai_beliefs TO service_role;
GRANT SELECT, INSERT ON TABLE public.radar_ai_belief_revisions, public.radar_ai_operation_reviews TO service_role;

COMMENT ON TABLE public.radar_ai_beliefs IS
  'Private versioned claim memory. Claims must be scoped and evidence-backed; a model output is never evidence.';
COMMENT ON TABLE public.radar_ai_belief_revisions IS
  'Append-only audit history for Radar AI belief proposals, reinforcement, contesting, and corrections.';
COMMENT ON TABLE public.radar_ai_operation_reviews IS
  'Metadata-only self-review telemetry. Intentionally excludes prompts, answer text, and learner identifiers.';

-- Private metadata for DPO, training runs and contest-specialized model versions.
-- Existing examples remain out of training until domain and exam_context are explicitly populated.
ALTER TABLE public.radar_ai_training_examples
  ADD COLUMN IF NOT EXISTS domain text,
  ADD COLUMN IF NOT EXISTS exam_context text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='radar_ai_training_examples_domain_check') THEN
    ALTER TABLE public.radar_ai_training_examples
      ADD CONSTRAINT radar_ai_training_examples_domain_check
      CHECK (domain IS NULL OR domain = 'public-exams-br') NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='radar_ai_training_examples_exam_context_check') THEN
    ALTER TABLE public.radar_ai_training_examples
      ADD CONSTRAINT radar_ai_training_examples_exam_context_check
      CHECK (exam_context IS NULL OR exam_context IN (
        'public-exam','exam-board','public-notice','exam-question','exam-syllabus',
        'study-preparation','exam-relevant-legislation','exam-current-affairs','public-career'
      )) NOT VALID;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.radar_ai_training_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pair_key text NOT NULL UNIQUE,
  domain text NOT NULL DEFAULT 'public-exams-br' CHECK (domain = 'public-exams-br'),
  exam_context text NOT NULL CHECK (exam_context IN (
    'public-exam','exam-board','public-notice','exam-question','exam-syllabus',
    'study-preparation','exam-relevant-legislation','exam-current-affairs','public-career'
  )),
  task text NOT NULL CHECK (task IN (
    'tutor-explanation','question-analysis','error-diagnosis','question-generation',
    'study-planning','spacing-repair','source-validation','evidence-evaluation',
    'belief-revision','failure-analysis'
  )),
  prompt jsonb NOT NULL CHECK (jsonb_typeof(prompt) IN ('string','array')),
  chosen text NOT NULL CHECK (char_length(btrim(chosen)) >= 20),
  rejected text NOT NULL CHECK (char_length(btrim(rejected)) >= 20),
  references_json jsonb NOT NULL CHECK (jsonb_typeof(references_json) = 'array' AND jsonb_array_length(references_json) > 0),
  rights_status text NOT NULL CHECK (rights_status IN ('authorized','permission_granted','public_domain','official_publication','cc_by','cc_by_sa')),
  review_status text NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','approved','rejected')),
  dataset_split text NOT NULL DEFAULT 'train' CHECK (dataset_split IN ('train','validation','test')),
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (chosen <> rejected),
  CHECK ((review_status = 'pending') = (reviewed_at IS NULL)),
  CHECK (review_status = 'pending' OR reviewed_by IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS public.radar_ai_training_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  domain text NOT NULL DEFAULT 'public-exams-br' CHECK (domain = 'public-exams-br'),
  method text NOT NULL CHECK (method IN ('sft-lora','dpo-lora','domain-adaptation')),
  base_model text NOT NULL,
  dataset_fingerprint text NOT NULL CHECK (char_length(dataset_fingerprint) = 64),
  dataset_counts jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(dataset_counts) = 'object'),
  compute_provider text CHECK (compute_provider IS NULL OR compute_provider IN ('kaggle-free','colab-free','local-free')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','completed','failed','cancelled')),
  artifact_storage_path text,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metrics) = 'object'),
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (finished_at IS NULL OR started_at IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS public.radar_ai_model_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_key text NOT NULL UNIQUE,
  domain text NOT NULL DEFAULT 'public-exams-br' CHECK (domain = 'public-exams-br'),
  base_model text NOT NULL,
  adapter_storage_path text NOT NULL,
  training_run_id uuid REFERENCES public.radar_ai_training_runs(id) ON DELETE RESTRICT,
  benchmark_fingerprint text NOT NULL CHECK (char_length(benchmark_fingerprint) = 64),
  benchmark_scores jsonb NOT NULL CHECK (jsonb_typeof(benchmark_scores) = 'object'),
  status text NOT NULL DEFAULT 'candidate' CHECK (status IN ('candidate','approved','active','rejected','retired')),
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status IN ('approved','active')) = (approved_at IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS radar_ai_one_active_model_per_domain_idx
  ON public.radar_ai_model_versions(domain) WHERE status = 'active';

ALTER TABLE public.radar_ai_training_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.radar_ai_training_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.radar_ai_model_versions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.radar_ai_training_preferences, public.radar_ai_training_runs, public.radar_ai_model_versions
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.radar_ai_training_preferences, public.radar_ai_training_runs, public.radar_ai_model_versions
  TO service_role;

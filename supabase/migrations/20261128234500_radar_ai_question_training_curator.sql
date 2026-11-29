-- Explicit, auditable rights review for question-based Radar AI training.
-- The project owner confirms that the official exam materials included here are authorized for training;
-- imports must still have an accepted upstream rights review and an administrator attestation.
ALTER TABLE public.radar_ai_training_examples
  ADD COLUMN IF NOT EXISTS source_question_id bigint REFERENCES public.study_questions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS training_rights_basis text,
  ADD COLUMN IF NOT EXISTS training_rights_proof_url text,
  ADD COLUMN IF NOT EXISTS training_rights_note text,
  ADD COLUMN IF NOT EXISTS training_rights_checked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS training_rights_checked_at timestamptz;

ALTER TABLE public.radar_ai_training_preferences
  ADD COLUMN IF NOT EXISTS training_rights_basis text,
  ADD COLUMN IF NOT EXISTS training_rights_proof_url text,
  ADD COLUMN IF NOT EXISTS training_rights_note text,
  ADD COLUMN IF NOT EXISTS training_rights_checked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS training_rights_checked_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='radar_ai_training_examples_training_rights_basis_check') THEN
    ALTER TABLE public.radar_ai_training_examples
      ADD CONSTRAINT radar_ai_training_examples_training_rights_basis_check
      CHECK (training_rights_basis IS NULL OR training_rights_basis IN (
        'own_content','written_permission','official_publication','public_domain','cc_by','cc_by_sa'
      )) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='radar_ai_training_preferences_training_rights_basis_check') THEN
    ALTER TABLE public.radar_ai_training_preferences
      ADD CONSTRAINT radar_ai_training_preferences_training_rights_basis_check
      CHECK (training_rights_basis IS NULL OR training_rights_basis IN (
        'own_content','written_permission','official_publication','public_domain','cc_by','cc_by_sa'
      )) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='radar_ai_training_examples_training_rights_approval_check') THEN
    ALTER TABLE public.radar_ai_training_examples
      ADD CONSTRAINT radar_ai_training_examples_training_rights_approval_check
      CHECK (
        review_status <> 'approved'
        OR (
          reviewed_by IS NOT NULL
          AND training_rights_checked_by IS NOT NULL
          AND training_rights_checked_at IS NOT NULL
          AND training_rights_basis IS NOT NULL
          AND training_rights_proof_url ~ '^https://'
          AND char_length(btrim(coalesce(training_rights_note,''))) >= 20
        )
      ) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='radar_ai_training_preferences_training_rights_approval_check') THEN
    ALTER TABLE public.radar_ai_training_preferences
      ADD CONSTRAINT radar_ai_training_preferences_training_rights_approval_check
      CHECK (
        review_status <> 'approved'
        OR (
          reviewed_by IS NOT NULL
          AND training_rights_checked_by IS NOT NULL
          AND training_rights_checked_at IS NOT NULL
          AND training_rights_basis IS NOT NULL
          AND training_rights_proof_url ~ '^https://'
          AND char_length(btrim(coalesce(training_rights_note,''))) >= 20
        )
      ) NOT VALID;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS radar_ai_training_examples_source_question_uidx
  ON public.radar_ai_training_examples(source_question_id)
  WHERE source_question_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS radar_ai_training_examples_approved_export_idx
  ON public.radar_ai_training_examples(domain, task, dataset_split, created_at DESC)
  WHERE review_status = 'approved' AND training_rights_checked_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS radar_ai_training_preferences_approved_export_idx
  ON public.radar_ai_training_preferences(domain, task, dataset_split, created_at DESC)
  WHERE review_status = 'approved' AND training_rights_checked_at IS NOT NULL;

COMMENT ON COLUMN public.radar_ai_training_examples.source_question_id IS
  'Provenance link to the EditalRadar question used to curate this supervised example.';
COMMENT ON COLUMN public.radar_ai_training_examples.training_rights_basis IS
  'Specific training-rights basis confirmed by an administrator; official-publication imports also require an accepted upstream rights review.';
COMMENT ON COLUMN public.radar_ai_training_preferences.training_rights_basis IS
  'Specific basis confirmed by an administrator for model-training use; official publication alone is not a basis.';

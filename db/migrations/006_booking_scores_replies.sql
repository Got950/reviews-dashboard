-- Official Booking.com Guest Review API: property score snapshots + reply submissions.
-- Scores come from GET /review-api/properties/{id}/score (documented aggregated scores).
-- Replies are POSTed to /review-api/properties/{id}/reviews/{review_id}.

ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS last_score_sync_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_score_sync_status text,
  ADD COLUMN IF NOT EXISTS last_score_sync_error text;

ALTER TABLE reviews
  ADD COLUMN IF NOT EXISTS property_reply_text text,
  ADD COLUMN IF NOT EXISTS property_reply_updated_at timestamptz;

CREATE TABLE IF NOT EXISTS booking_property_scores (
  id bigserial PRIMARY KEY,
  property_id text NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
  booking_property_id text NOT NULL,
  review_score numeric,
  review_count integer,
  category_scores jsonb NOT NULL DEFAULT '{}'::jsonb,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  content_hash text NOT NULL,
  raw jsonb,
  CONSTRAINT booking_property_scores_property_hash_uidx UNIQUE (property_id, content_hash)
);

CREATE INDEX IF NOT EXISTS booking_property_scores_property_fetched_idx
  ON booking_property_scores (property_id, fetched_at DESC);

CREATE TABLE IF NOT EXISTS booking_review_replies (
  id bigserial PRIMARY KEY,
  review_id text NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  property_id text NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
  source_review_id text NOT NULL,
  booking_property_id text NOT NULL,
  reply_text text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'submitted', 'failed')),
  submitted_by text,
  provider_ruid text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz
);

CREATE INDEX IF NOT EXISTS booking_review_replies_review_id_idx
  ON booking_review_replies (review_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS booking_review_replies_active_uidx
  ON booking_review_replies (review_id)
  WHERE status IN ('pending', 'submitted');

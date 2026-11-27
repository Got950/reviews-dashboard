-- Azzurro Review Insights — core relational schema
-- Native PostgreSQL (no Supabase). Apply via: pnpm db:migrate

CREATE TABLE IF NOT EXISTS schema_migrations (
  id text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS properties (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  short_name text NOT NULL,
  location text,
  city text,
  country text,
  color text,
  provisional boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reviews (
  id text PRIMARY KEY,
  property_id text NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
  source text NOT NULL CHECK (source IN ('Booking.com', 'demo')),
  source_review_id text,
  source_url text,
  review_date date,
  submitted_at timestamptz NOT NULL,
  text text NOT NULL,
  positive_text text,
  negative_text text,
  language text,
  rating numeric,
  rating_scale_max numeric NOT NULL DEFAULT 10,
  reviewer_name text,
  ingested_at timestamptz NOT NULL DEFAULT now(),
  is_demo boolean NOT NULL DEFAULT false,
  raw jsonb,
  CONSTRAINT reviews_rating_scale_positive CHECK (rating_scale_max > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS reviews_source_review_id_uidx
  ON reviews (source_review_id)
  WHERE source_review_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS reviews_property_id_idx ON reviews (property_id);
CREATE INDEX IF NOT EXISTS reviews_submitted_at_idx ON reviews (submitted_at DESC);
CREATE INDEX IF NOT EXISTS reviews_is_demo_idx ON reviews (is_demo);
CREATE INDEX IF NOT EXISTS reviews_rating_idx ON reviews (rating);
CREATE INDEX IF NOT EXISTS reviews_property_submitted_idx
  ON reviews (property_id, submitted_at DESC);

-- Dedup helper for rows without source_review_id
CREATE UNIQUE INDEX IF NOT EXISTS reviews_dedupe_hash_uidx
  ON reviews (
    property_id,
    submitted_at,
    md5(left(text, 80))
  )
  WHERE source_review_id IS NULL;

CREATE TABLE IF NOT EXISTS sentiment_analyses (
  review_id text PRIMARY KEY REFERENCES reviews(id) ON DELETE CASCADE,
  sentiment text NOT NULL CHECK (sentiment IN ('positive', 'neutral', 'negative')),
  sentiment_score numeric NOT NULL DEFAULT 0,
  confidence numeric NOT NULL DEFAULT 0,
  method text NOT NULL,
  version text NOT NULL,
  analyzed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sentiment_analyses_sentiment_idx
  ON sentiment_analyses (sentiment);

CREATE TABLE IF NOT EXISTS aspect_analyses (
  id bigserial PRIMARY KEY,
  review_id text NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  aspect text NOT NULL,
  sentiment text NOT NULL CHECK (sentiment IN ('positive', 'neutral', 'negative')),
  confidence numeric NOT NULL DEFAULT 0,
  snippet text NOT NULL DEFAULT '',
  CONSTRAINT aspect_analyses_review_aspect_uidx UNIQUE (review_id, aspect)
);

CREATE INDEX IF NOT EXISTS aspect_analyses_aspect_idx ON aspect_analyses (aspect);
CREATE INDEX IF NOT EXISTS aspect_analyses_review_id_idx ON aspect_analyses (review_id);
CREATE INDEX IF NOT EXISTS aspect_analyses_aspect_sentiment_idx
  ON aspect_analyses (aspect, sentiment);

CREATE TABLE IF NOT EXISTS ai_insights (
  id text PRIMARY KEY,
  scope_property_id text,
  property_label text NOT NULL,
  date_from date,
  date_to date,
  scope_hash text NOT NULL,
  ai_generated boolean NOT NULL DEFAULT false,
  ai_available boolean NOT NULL DEFAULT false,
  ai_summary text,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  deterministic_fallback boolean NOT NULL DEFAULT true,
  sample_size integer NOT NULL DEFAULT 0,
  generated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_insights_scope_hash_uidx UNIQUE (scope_hash)
);

CREATE INDEX IF NOT EXISTS ai_insights_generated_at_idx
  ON ai_insights (generated_at DESC);
CREATE INDEX IF NOT EXISTS ai_insights_scope_property_idx
  ON ai_insights (scope_property_id);

-- Legacy Hostaway/Google approval workflow (not used by primary Azzurro UI)
CREATE TABLE IF NOT EXISTS approvals (
  review_id text PRIMARY KEY,
  approved boolean NOT NULL,
  approved_by text,
  approved_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app_meta (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

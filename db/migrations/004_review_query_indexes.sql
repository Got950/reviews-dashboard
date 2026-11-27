-- Indexes aligned to server-side filter / pagination patterns in review-query.ts

CREATE INDEX IF NOT EXISTS reviews_text_trgm_ready_idx ON reviews (submitted_at DESC, property_id);

-- Support sentiment + property filter combinations
CREATE INDEX IF NOT EXISTS sentiment_analyses_review_sentiment_idx
  ON sentiment_analyses (review_id, sentiment);

-- Support search-ish scans on reviewer when present
CREATE INDEX IF NOT EXISTS reviews_reviewer_name_idx
  ON reviews (reviewer_name)
  WHERE reviewer_name IS NOT NULL;

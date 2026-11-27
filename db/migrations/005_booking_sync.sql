-- Booking.com authorised sync: property connector fields + sync run monitoring.
-- booking_property_id / booking_url stay NULL until Azzurro supplies authorised IDs.
-- Do not invent Booking.com property IDs or listing URLs.

ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS booking_property_id text,
  ADD COLUMN IF NOT EXISTS booking_url text,
  ADD COLUMN IF NOT EXISTS last_sync_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_sync_status text,
  ADD COLUMN IF NOT EXISTS last_sync_error text;

CREATE UNIQUE INDEX IF NOT EXISTS properties_booking_property_id_uidx
  ON properties (booking_property_id)
  WHERE booking_property_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS booking_sync_runs (
  id bigserial PRIMARY KEY,
  trigger text NOT NULL CHECK (trigger IN ('manual', 'scheduled', 'startup')),
  status text NOT NULL CHECK (status IN ('running', 'success', 'partial', 'failed', 'skipped')),
  provider text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  next_scheduled_at timestamptz,
  properties_targeted integer NOT NULL DEFAULT 0,
  reviews_fetched integer NOT NULL DEFAULT 0,
  reviews_imported integer NOT NULL DEFAULT 0,
  reviews_updated integer NOT NULL DEFAULT 0,
  reviews_duplicates integer NOT NULL DEFAULT 0,
  reviews_skipped integer NOT NULL DEFAULT 0,
  reviews_failed integer NOT NULL DEFAULT 0,
  error_message text,
  property_results jsonb NOT NULL DEFAULT '[]'::jsonb
);

CREATE INDEX IF NOT EXISTS booking_sync_runs_started_at_idx
  ON booking_sync_runs (started_at DESC);

CREATE TABLE IF NOT EXISTS booking_sync_cursors (
  property_id text PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  from_date date,
  next_page_url text,
  last_success_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

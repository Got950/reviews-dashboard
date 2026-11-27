import type { PoolClient } from 'pg';
import {
  isAllowedPropertyId,
  loadBookingSyncConfig,
} from '@/lib/booking-sync/config';
import {
  ALLOWED_PROPERTY_IDS,
  type PropertySyncResult,
  type SyncPropertyConfig,
  type SyncRunStatus,
  type SyncRunSummary,
  type SyncTrigger,
  type AllowedPropertyId,
} from '@/lib/booking-sync/types';
import { getPool, query } from '@/lib/db/pool';

export type SyncPropertyRow = {
  id: string;
  name: string;
  active: boolean;
  booking_property_id: string | null;
  booking_url: string | null;
  last_sync_at: string | Date | null;
  last_sync_status: string | null;
  last_sync_error: string | null;
};

export type SyncCursorRow = {
  property_id: string;
  from_date: string | Date | null;
  next_page_url: string | null;
  last_success_at: string | Date | null;
};

function toIso(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toISOString();
}

function toDateOnly(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

export function mapSyncPropertyRow(row: SyncPropertyRow): SyncPropertyConfig | null {
  if (!isAllowedPropertyId(row.id)) return null;
  return {
    id: row.id,
    name: row.name,
    active: Boolean(row.active),
    bookingPropertyId: row.booking_property_id,
    bookingUrl: row.booking_url,
    lastSyncAt: toIso(row.last_sync_at),
    lastSyncStatus: row.last_sync_status,
    lastSyncError: row.last_sync_error,
  };
}

/** Load the four allowlisted properties from PostgreSQL, applying env overrides for IDs/URLs. */
export async function listSyncProperties(): Promise<SyncPropertyConfig[]> {
  const cfg = loadBookingSyncConfig();
  const { rows } = await query<SyncPropertyRow>(
    `SELECT id, name, active, booking_property_id, booking_url,
            last_sync_at, last_sync_status, last_sync_error
     FROM properties
     WHERE id = ANY($1::text[])
     ORDER BY name ASC`,
    [ALLOWED_PROPERTY_IDS as unknown as string[]]
  );

  const byId = new Map(rows.map((r) => [r.id, r]));
  const out: SyncPropertyConfig[] = [];

  for (const id of ALLOWED_PROPERTY_IDS) {
    const row = byId.get(id);
    if (!row) continue;
    const mapped = mapSyncPropertyRow(row);
    if (!mapped) continue;

    const overrideId = cfg.propertyIdOverrides[id];
    const overrideUrl = cfg.propertyUrlOverrides[id];
    out.push({
      ...mapped,
      bookingPropertyId: overrideId || mapped.bookingPropertyId,
      bookingUrl: overrideUrl || mapped.bookingUrl,
    });
  }
  return out;
}

export async function getSyncCursor(propertyId: AllowedPropertyId): Promise<{
  fromDate: string | null;
  nextPageUrl: string | null;
}> {
  const { rows } = await query<SyncCursorRow>(
    `SELECT property_id, from_date, next_page_url, last_success_at
     FROM booking_sync_cursors WHERE property_id = $1`,
    [propertyId]
  );
  const row = rows[0];
  return {
    fromDate: toDateOnly(row?.from_date ?? null),
    nextPageUrl: row?.next_page_url ?? null,
  };
}

export async function saveSyncCursor(
  propertyId: AllowedPropertyId,
  cursor: { fromDate: string | null; nextPageUrl: string | null },
  client?: PoolClient
): Promise<void> {
  const sql = `INSERT INTO booking_sync_cursors (property_id, from_date, next_page_url, last_success_at, updated_at)
               VALUES ($1, $2, $3, now(), now())
               ON CONFLICT (property_id) DO UPDATE SET
                 from_date = EXCLUDED.from_date,
                 next_page_url = EXCLUDED.next_page_url,
                 last_success_at = now(),
                 updated_at = now()`;
  const params = [propertyId, cursor.fromDate, cursor.nextPageUrl];
  if (client) await client.query(sql, params);
  else await query(sql, params);
}

export async function markPropertySyncResult(
  propertyId: AllowedPropertyId,
  result: Pick<PropertySyncResult, 'status' | 'error'>
): Promise<void> {
  await query(
    `UPDATE properties
     SET last_sync_at = CASE WHEN $2 = 'success' THEN now() ELSE last_sync_at END,
         last_sync_status = $2,
         last_sync_error = $3
     WHERE id = $1`,
    [propertyId, result.status, result.error]
  );
}

export async function beginSyncRun(input: {
  trigger: SyncTrigger;
  provider: string;
  propertiesTargeted: number;
  nextScheduledAt: string | null;
}): Promise<number> {
  const { rows } = await query<{ id: string }>(
    `INSERT INTO booking_sync_runs (
       trigger, status, provider, properties_targeted, next_scheduled_at
     ) VALUES ($1, 'running', $2, $3, $4)
     RETURNING id::text AS id`,
    [input.trigger, input.provider, input.propertiesTargeted, input.nextScheduledAt]
  );
  return Number(rows[0]!.id);
}

export async function finishSyncRun(
  id: number,
  patch: {
    status: SyncRunStatus;
    reviewsFetched: number;
    reviewsImported: number;
    reviewsUpdated: number;
    reviewsDuplicates: number;
    reviewsSkipped: number;
    reviewsFailed: number;
    errorMessage: string | null;
    propertyResults: PropertySyncResult[];
    nextScheduledAt: string | null;
  }
): Promise<void> {
  await query(
    `UPDATE booking_sync_runs SET
       status = $2,
       finished_at = now(),
       next_scheduled_at = $3,
       reviews_fetched = $4,
       reviews_imported = $5,
       reviews_updated = $6,
       reviews_duplicates = $7,
       reviews_skipped = $8,
       reviews_failed = $9,
       error_message = $10,
       property_results = $11::jsonb
     WHERE id = $1`,
    [
      id,
      patch.status,
      patch.nextScheduledAt,
      patch.reviewsFetched,
      patch.reviewsImported,
      patch.reviewsUpdated,
      patch.reviewsDuplicates,
      patch.reviewsSkipped,
      patch.reviewsFailed,
      patch.errorMessage,
      JSON.stringify(patch.propertyResults),
    ]
  );
}

type SyncRunRow = {
  id: string;
  trigger: SyncTrigger;
  status: SyncRunStatus;
  provider: string;
  started_at: string | Date;
  finished_at: string | Date | null;
  next_scheduled_at: string | Date | null;
  properties_targeted: number;
  reviews_fetched: number;
  reviews_imported: number;
  reviews_updated: number;
  reviews_duplicates: number;
  reviews_skipped: number;
  reviews_failed: number;
  error_message: string | null;
  property_results: PropertySyncResult[] | null;
};

function mapSyncRunRow(row: SyncRunRow): SyncRunSummary {
  return {
    id: Number(row.id),
    trigger: row.trigger,
    status: row.status,
    provider: row.provider as SyncRunSummary['provider'],
    startedAt: toIso(row.started_at)!,
    finishedAt: toIso(row.finished_at),
    nextScheduledAt: toIso(row.next_scheduled_at),
    propertiesTargeted: Number(row.properties_targeted ?? 0),
    reviewsFetched: Number(row.reviews_fetched ?? 0),
    reviewsImported: Number(row.reviews_imported ?? 0),
    reviewsUpdated: Number(row.reviews_updated ?? 0),
    reviewsDuplicates: Number(row.reviews_duplicates ?? 0),
    reviewsSkipped: Number(row.reviews_skipped ?? 0),
    reviewsFailed: Number(row.reviews_failed ?? 0),
    errorMessage: row.error_message,
    propertyResults: Array.isArray(row.property_results) ? row.property_results : [],
  };
}

export async function getLatestSyncRun(): Promise<SyncRunSummary | null> {
  const { rows } = await query<SyncRunRow>(
    `SELECT * FROM booking_sync_runs ORDER BY started_at DESC LIMIT 1`
  );
  return rows[0] ? mapSyncRunRow(rows[0]) : null;
}

export async function getLatestSuccessfulSyncAt(): Promise<string | null> {
  const { rows } = await query<{ finished_at: string | Date | null }>(
    `SELECT finished_at FROM booking_sync_runs
     WHERE status IN ('success', 'partial')
     ORDER BY finished_at DESC NULLS LAST
     LIMIT 1`
  );
  return toIso(rows[0]?.finished_at ?? null);
}

export async function getSyncAggregateTotals(): Promise<{
  collected: number;
  duplicatesSkipped: number;
  updated: number;
  failedAttempts: number;
}> {
  const { rows } = await query<{
    collected: string;
    duplicates: string;
    updated: string;
    failed: string;
  }>(
    `SELECT
       COALESCE(SUM(reviews_imported), 0)::text AS collected,
       COALESCE(SUM(reviews_duplicates), 0)::text AS duplicates,
       COALESCE(SUM(reviews_updated), 0)::text AS updated,
       COUNT(*) FILTER (WHERE status = 'failed')::text AS failed
     FROM booking_sync_runs`
  );
  return {
    collected: Number(rows[0]?.collected ?? 0),
    duplicatesSkipped: Number(rows[0]?.duplicates ?? 0),
    updated: Number(rows[0]?.updated ?? 0),
    failedAttempts: Number(rows[0]?.failed ?? 0),
  };
}

export async function isSyncRunActive(): Promise<boolean> {
  const { rows } = await query<{ n: string }>(
    `SELECT COUNT(*)::text AS n FROM booking_sync_runs
     WHERE status = 'running'
       AND started_at > now() - interval '2 hours'`
  );
  return Number(rows[0]?.n ?? 0) > 0;
}

/**
 * PostgreSQL session advisory lock — prevents overlapping sync jobs.
 * Holds a dedicated pool client for the duration of `fn`.
 */
export async function withSyncLock<T>(
  fn: () => Promise<T>
): Promise<{ acquired: boolean; result?: T }> {
  const client = await getPool().connect();
  try {
    const { rows } = await client.query<{ locked: boolean }>(
      `SELECT pg_try_advisory_lock(hashtext('azzurro_booking_sync')) AS locked`
    );
    if (!rows[0]?.locked) {
      return { acquired: false };
    }
    try {
      const result = await fn();
      return { acquired: true, result };
    } finally {
      await client.query(
        `SELECT pg_advisory_unlock(hashtext('azzurro_booking_sync'))`
      );
    }
  } finally {
    client.release();
  }
}

export async function persistBookingPropertyIdsFromEnv(): Promise<void> {
  const cfg = loadBookingSyncConfig();
  for (const id of ALLOWED_PROPERTY_IDS) {
    const bookingId = cfg.propertyIdOverrides[id];
    const bookingUrl = cfg.propertyUrlOverrides[id];
    if (!bookingId && !bookingUrl) continue;
    await query(
      `UPDATE properties SET
         booking_property_id = COALESCE($2, booking_property_id),
         booking_url = COALESCE($3, booking_url)
       WHERE id = $1`,
      [id, bookingId ?? null, bookingUrl ?? null]
    );
  }
}

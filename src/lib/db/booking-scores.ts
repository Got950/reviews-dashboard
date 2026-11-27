import { createHash } from 'crypto';
import { ALLOWED_PROPERTY_IDS } from '@/lib/booking-sync/types';
import type {
  OfficialScoreView,
  PropertyScoreSnapshot,
  ProviderPropertyScores,
  ProviderScoreCategory,
} from '@/lib/booking-sync/types';
import { listSyncProperties } from '@/lib/db/booking-sync';
import { query } from '@/lib/db/pool';
import { PROPERTY_BY_ID } from '@/data/properties';

type ScoreRow = {
  id: string;
  property_id: string;
  booking_property_id: string;
  review_score: string | number | null;
  review_count: number | null;
  category_scores: Record<string, ProviderScoreCategory> | null;
  fetched_at: string | Date;
  content_hash: string;
};

function toIso(value: string | Date): string {
  if (value instanceof Date) return value.toISOString();
  return new Date(value).toISOString();
}

function toNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export function scoreContentHash(scores: ProviderPropertyScores): string {
  const payload = JSON.stringify({
    reviewScore: scores.reviewScore,
    reviewCount: scores.reviewCount,
    categories: scores.categories,
  });
  return createHash('sha256').update(payload).digest('hex').slice(0, 32);
}

function mapScoreRow(row: ScoreRow): PropertyScoreSnapshot {
  return {
    id: Number(row.id),
    propertyId: row.property_id,
    bookingPropertyId: row.booking_property_id,
    reviewScore: toNumber(row.review_score),
    reviewCount: row.review_count == null ? null : Number(row.review_count),
    categoryScores: row.category_scores ?? {},
    fetchedAt: toIso(row.fetched_at),
  };
}

/**
 * Insert a score snapshot only when the content hash differs from an existing row.
 * Returns whether a new snapshot was stored.
 */
export async function savePropertyScoreSnapshot(
  propertyId: string,
  scores: ProviderPropertyScores
): Promise<{ inserted: boolean; snapshot: PropertyScoreSnapshot | null }> {
  // Unavailable / empty official score — do not fabricate a snapshot.
  if (scores.reviewScore == null && Object.keys(scores.categories).length === 0) {
    return { inserted: false, snapshot: null };
  }

  const hash = scoreContentHash(scores);
  const { rows } = await query<ScoreRow>(
    `INSERT INTO booking_property_scores (
       property_id, booking_property_id, review_score, review_count,
       category_scores, content_hash, raw, fetched_at
     ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7::jsonb, now())
     ON CONFLICT (property_id, content_hash) DO NOTHING
     RETURNING *`,
    [
      propertyId,
      scores.bookingPropertyId,
      scores.reviewScore,
      scores.reviewCount,
      JSON.stringify(scores.categories),
      hash,
      JSON.stringify(scores.raw),
    ]
  );

  if (rows[0]) {
    return { inserted: true, snapshot: mapScoreRow(rows[0]) };
  }

  const existing = await query<ScoreRow>(
    `SELECT * FROM booking_property_scores
     WHERE property_id = $1 AND content_hash = $2
     LIMIT 1`,
    [propertyId, hash]
  );
  return {
    inserted: false,
    snapshot: existing.rows[0] ? mapScoreRow(existing.rows[0]) : null,
  };
}

export async function markPropertyScoreSync(
  propertyId: string,
  result: { status: 'success' | 'failed' | 'skipped'; error: string | null }
): Promise<void> {
  await query(
    `UPDATE properties SET
       last_score_sync_at = CASE WHEN $2 = 'success' THEN now() ELSE last_score_sync_at END,
       last_score_sync_status = $2,
       last_score_sync_error = $3
     WHERE id = $1`,
    [propertyId, result.status, result.error]
  );
}

export async function listLatestScoresByProperty(): Promise<Map<string, PropertyScoreSnapshot>> {
  const { rows } = await query<ScoreRow>(
    `SELECT DISTINCT ON (property_id) *
     FROM booking_property_scores
     WHERE property_id = ANY($1::text[])
     ORDER BY property_id, fetched_at DESC`,
    [ALLOWED_PROPERTY_IDS as unknown as string[]]
  );
  return new Map(rows.map((r) => [r.property_id, mapScoreRow(r)]));
}

export async function listScoreHistory(
  propertyId: string,
  limit = 20
): Promise<PropertyScoreSnapshot[]> {
  const { rows } = await query<ScoreRow>(
    `SELECT * FROM booking_property_scores
     WHERE property_id = $1
     ORDER BY fetched_at DESC
     LIMIT $2`,
    [propertyId, limit]
  );
  return rows.map(mapScoreRow);
}

export async function getOfficialScoresView(): Promise<OfficialScoreView[]> {
  const properties = await listSyncProperties();
  const latest = await listLatestScoresByProperty();

  const views: OfficialScoreView[] = [];
  for (const property of properties) {
    const seed = PROPERTY_BY_ID[property.id];
    const history = await listScoreHistory(property.id, 12);
    views.push({
      propertyId: property.id,
      propertyName: property.name,
      shortName: seed?.shortName,
      color: seed?.color,
      bookingPropertyId: property.bookingPropertyId,
      current: latest.get(property.id) ?? history[0] ?? null,
      history,
      lastScoreSyncAt: null,
      lastScoreSyncStatus: null,
      lastScoreSyncError: null,
    });
  }

  // Attach score sync columns from properties.
  const { rows } = await query<{
    id: string;
    last_score_sync_at: string | Date | null;
    last_score_sync_status: string | null;
    last_score_sync_error: string | null;
  }>(
    `SELECT id, last_score_sync_at, last_score_sync_status, last_score_sync_error
     FROM properties WHERE id = ANY($1::text[])`,
    [ALLOWED_PROPERTY_IDS as unknown as string[]]
  );
  const meta = new Map(rows.map((r) => [r.id, r]));

  return views.map((v) => {
    const m = meta.get(v.propertyId);
    return {
      ...v,
      lastScoreSyncAt: m?.last_score_sync_at
        ? toIso(m.last_score_sync_at)
        : null,
      lastScoreSyncStatus: m?.last_score_sync_status ?? null,
      lastScoreSyncError: m?.last_score_sync_error ?? null,
    };
  });
}

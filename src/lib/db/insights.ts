import { createHash } from 'crypto';
import { isoDateUtc, startOfIsoWeekUtc } from '@/lib/analytics/compute';
import { ANALYSIS_VERSION } from '@/lib/aspects/taxonomy';
import { query } from '@/lib/db/pool';
import type { InsightsPayload } from '@/lib/insights/generate';

/** Bump when the AI prompt / deterministic insight schema changes. */
export const INSIGHT_PROMPT_VERSION = '1.1.0';

export type AiInsightRecord = InsightsPayload & {
  id: string;
  scopeHash: string;
  sampleSize: number;
  analysisVersion: string;
  promptVersion: string;
  cached?: boolean;
};

export type InsightScopeInput = {
  propertyId: string;
  dateFrom: string | null;
  dateTo: string | null;
  sentiment: string;
  aspect: string;
  search: string;
  minRating: number;
  maxRating: number;
  sampleSize: number;
  reviewFingerprint: string;
  /**
   * ISO week start (YYYY-MM-DD, UTC Monday) for calendar-week insights.
   * Required so "this week" copy does not survive a week boundary via cache.
   */
  weekStart: string;
};

export function buildInsightScopeHash(input: InsightScopeInput): string {
  const raw = JSON.stringify({
    ...input,
    analysisVersion: ANALYSIS_VERSION,
    promptVersion: INSIGHT_PROMPT_VERSION,
  });
  return createHash('sha256').update(raw).digest('hex').slice(0, 32);
}

/** Stable fingerprint of the filtered review set (ids + analysis versions). */
export function reviewSetFingerprint(reviews: { id: string; analysis: { version: string } | null }[]): string {
  const parts = reviews
    .map((r) => `${r.id}:${r.analysis?.version ?? 'none'}`)
    .sort();
  return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 24);
}

export async function saveAiInsight(
  payload: InsightsPayload,
  sampleSize: number,
  scopeHash: string
): Promise<AiInsightRecord> {
  const id = `insight-${scopeHash}`;

  await query(
    `INSERT INTO ai_insights (
      id, scope_property_id, property_label, date_from, date_to, scope_hash,
      ai_generated, ai_available, ai_summary, items, deterministic_fallback,
      sample_size, generated_at
    ) VALUES (
      $1, $2, $3, $4, $5, $6,
      $7, $8, $9, $10::jsonb, $11,
      $12, $13
    )
    ON CONFLICT (scope_hash) DO UPDATE SET
      property_label = EXCLUDED.property_label,
      date_from = EXCLUDED.date_from,
      date_to = EXCLUDED.date_to,
      ai_generated = EXCLUDED.ai_generated,
      ai_available = EXCLUDED.ai_available,
      ai_summary = EXCLUDED.ai_summary,
      items = EXCLUDED.items,
      deterministic_fallback = EXCLUDED.deterministic_fallback,
      sample_size = EXCLUDED.sample_size,
      generated_at = EXCLUDED.generated_at`,
    [
      id,
      payload.scope.propertyId === 'all' ? null : payload.scope.propertyId,
      payload.scope.propertyLabel,
      payload.scope.dateFrom,
      payload.scope.dateTo,
      scopeHash,
      payload.aiGenerated,
      payload.aiAvailable,
      payload.aiSummary,
      JSON.stringify(payload.items),
      payload.deterministicFallback,
      sampleSize,
      payload.generatedAt,
    ]
  );

  return {
    ...payload,
    id,
    scopeHash,
    sampleSize,
    analysisVersion: ANALYSIS_VERSION,
    promptVersion: INSIGHT_PROMPT_VERSION,
  };
}

export async function getCachedAiInsight(scopeHash: string): Promise<AiInsightRecord | null> {
  const { rows } = await query<{
    id: string;
    scope_property_id: string | null;
    property_label: string;
    date_from: string | Date | null;
    date_to: string | Date | null;
    scope_hash: string;
    ai_generated: boolean;
    ai_available: boolean;
    ai_summary: string | null;
    items: InsightsPayload['items'];
    deterministic_fallback: boolean;
    sample_size: number;
    generated_at: string | Date;
  }>('SELECT * FROM ai_insights WHERE scope_hash = $1', [scopeHash]);

  const row = rows[0];
  if (!row) return null;

  const toDate = (v: string | Date | null): string | null => {
    if (!v) return null;
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    return String(v).slice(0, 10);
  };

  return {
    id: row.id,
    scopeHash: row.scope_hash,
    sampleSize: row.sample_size,
    analysisVersion: ANALYSIS_VERSION,
    promptVersion: INSIGHT_PROMPT_VERSION,
    cached: true,
    generatedAt:
      row.generated_at instanceof Date
        ? row.generated_at.toISOString()
        : new Date(row.generated_at).toISOString(),
    scope: {
      propertyId: row.scope_property_id ?? 'all',
      propertyLabel: row.property_label,
      dateFrom: toDate(row.date_from),
      dateTo: toDate(row.date_to),
    },
    aiGenerated: row.ai_generated,
    aiAvailable: row.ai_available,
    aiSummary: row.ai_summary,
    items: row.items,
    deterministicFallback: row.deterministic_fallback,
  };
}

/** Drop cached AI insights after genuine review corpus changes. */
export async function clearAiInsights(): Promise<void> {
  await query('DELETE FROM ai_insights');
}

/** @deprecated Prefer getCachedAiInsight with explicit scope hash. */
export async function getLatestAiInsight(
  scope: InsightsPayload['scope'],
  sampleSize: number
): Promise<AiInsightRecord | null> {
  const scopeHash = buildInsightScopeHash({
    propertyId: scope.propertyId,
    dateFrom: scope.dateFrom,
    dateTo: scope.dateTo,
    sentiment: 'all',
    aspect: 'all',
    search: '',
    minRating: 0,
    maxRating: 10,
    sampleSize,
    reviewFingerprint: `legacy:${sampleSize}`,
    weekStart: isoDateUtc(startOfIsoWeekUtc(new Date())),
  });
  return getCachedAiInsight(scopeHash);
}

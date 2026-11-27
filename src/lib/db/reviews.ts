import type { PoolClient } from 'pg';
import type { PropertyConfig } from '@/data/properties';
import { analyzeReviews } from '@/lib/analysis/analyze-review';
import { listActiveProperties } from '@/lib/db/properties';
import { query, withTransaction } from '@/lib/db/pool';
import {
  enrichReviews,
  mapReviewRow,
  type AspectRow,
  type ReviewRow,
  type SentimentRow,
} from '@/lib/db/mappers';
import type {
  AnalysisRecord,
  EnrichedReview,
  ImportReport,
  ReviewRecord,
} from '@/lib/types/reviews';
import {
  bootstrapDataSourceFromCorpus,
  getDataSourceState,
  setDemoDataSource,
  toStoreMeta,
  type StoreMeta,
} from '@/lib/data/data-source';
import { clearAiInsights } from '@/lib/db/insights';

export type { StoreMeta };

function dedupeKey(
  r: Pick<ReviewRecord, 'sourceReviewId' | 'propertyId' | 'submittedAt' | 'text'>
): string {
  if (r.sourceReviewId) return `src:${r.sourceReviewId}`;
  return `hash:${r.propertyId}|${r.submittedAt}|${r.text.slice(0, 80)}`;
}

async function upsertAnalysis(
  client: PoolClient,
  analysis: AnalysisRecord
): Promise<void> {
  await client.query(
    `INSERT INTO sentiment_analyses (
      review_id, sentiment, sentiment_score, confidence, method, version, analyzed_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7)
    ON CONFLICT (review_id) DO UPDATE SET
      sentiment = EXCLUDED.sentiment,
      sentiment_score = EXCLUDED.sentiment_score,
      confidence = EXCLUDED.confidence,
      method = EXCLUDED.method,
      version = EXCLUDED.version,
      analyzed_at = EXCLUDED.analyzed_at`,
    [
      analysis.reviewId,
      analysis.sentiment,
      analysis.sentimentScore,
      analysis.confidence,
      analysis.method,
      analysis.version,
      analysis.analyzedAt,
    ]
  );

  await client.query('DELETE FROM aspect_analyses WHERE review_id = $1', [
    analysis.reviewId,
  ]);

  for (const aspect of analysis.aspects) {
    await client.query(
      `INSERT INTO aspect_analyses (review_id, aspect, sentiment, confidence, snippet)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (review_id, aspect) DO UPDATE SET
         sentiment = EXCLUDED.sentiment,
         confidence = EXCLUDED.confidence,
         snippet = EXCLUDED.snippet`,
      [
        analysis.reviewId,
        aspect.aspect,
        aspect.sentiment,
        aspect.confidence,
        aspect.snippet,
      ]
    );
  }
}

async function insertReview(client: PoolClient, review: ReviewRecord): Promise<void> {
  await client.query(
    `INSERT INTO reviews (
      id, property_id, source, source_review_id, source_url, review_date, submitted_at,
      text, positive_text, negative_text, language, rating, rating_scale_max,
      reviewer_name, ingested_at, is_demo, property_reply_text, property_reply_updated_at, raw
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      $8, $9, $10, $11, $12, $13,
      $14, $15, $16, $17, $18, $19
    )`,
    [
      review.id,
      review.propertyId,
      review.source,
      review.sourceReviewId,
      review.sourceUrl,
      review.reviewDate || null,
      review.submittedAt,
      review.text,
      review.positiveText,
      review.negativeText,
      review.language,
      review.rating,
      review.ratingScaleMax,
      review.reviewerName,
      review.ingestedAt,
      review.isDemo,
      review.propertyReplyText ?? null,
      review.propertyReplyUpdatedAt ?? null,
      review.raw ? JSON.stringify(review.raw) : null,
    ]
  );
}

async function updateReviewBySourceId(
  client: PoolClient,
  review: ReviewRecord
): Promise<void> {
  await client.query(
    `UPDATE reviews SET
       source_url = $3,
       review_date = $4,
       submitted_at = $5,
       text = $6,
       positive_text = $7,
       negative_text = $8,
       language = $9,
       rating = $10,
       rating_scale_max = $11,
       reviewer_name = $12,
       ingested_at = $13,
       is_demo = false,
       property_reply_text = $14,
       property_reply_updated_at = $15,
       raw = $16
     WHERE property_id = $1 AND source_review_id = $2`,
    [
      review.propertyId,
      review.sourceReviewId,
      review.sourceUrl,
      review.reviewDate || null,
      review.submittedAt,
      review.text,
      review.positiveText,
      review.negativeText,
      review.language,
      review.rating,
      review.ratingScaleMax,
      review.reviewerName,
      review.ingestedAt,
      review.propertyReplyText ?? null,
      review.propertyReplyUpdatedAt ?? null,
      review.raw ? JSON.stringify(review.raw) : null,
    ]
  );
}

function contentFingerprint(
  r: Pick<
    ReviewRecord,
    | 'text'
    | 'positiveText'
    | 'negativeText'
    | 'rating'
    | 'reviewerName'
    | 'language'
    | 'propertyReplyText'
  >
): string {
  return [
    r.text,
    r.positiveText ?? '',
    r.negativeText ?? '',
    r.rating ?? '',
    r.reviewerName ?? '',
    r.language ?? '',
    r.propertyReplyText ?? '',
  ].join('|');
}

export async function computeStoreMeta(): Promise<StoreMeta> {
  const { rows } = await query<{
    total: string;
    demo_count: string;
    live_count: string;
    updated_at: string | Date | null;
  }>(
    `SELECT
       COUNT(*)::text AS total,
       COUNT(*) FILTER (WHERE is_demo)::text AS demo_count,
       COUNT(*) FILTER (WHERE NOT is_demo)::text AS live_count,
       MAX(ingested_at) AS updated_at
     FROM reviews`
  );

  const total = Number(rows[0]?.total ?? 0);
  const demoCount = Number(rows[0]?.demo_count ?? 0);
  const liveCount = Number(rows[0]?.live_count ?? 0);
  const updatedAt =
    rows[0]?.updated_at instanceof Date
      ? rows[0].updated_at.toISOString()
      : rows[0]?.updated_at
        ? new Date(rows[0].updated_at).toISOString()
        : new Date().toISOString();

  const state = await bootstrapDataSourceFromCorpus({
    totalReviews: total,
    demoCount,
    liveCount,
  });

  // Live mode never presents as demo, even if the corpus is temporarily empty.
  return toStoreMeta(state, updatedAt);
}

/** Whether the active dashboard corpus is DEMO (drives query filtering). */
export async function activeIsDemoFilter(): Promise<boolean | null> {
  const state = await getDataSourceState();
  if (state.mode === 'live') return false;
  if (state.mode === 'demo') return true;
  return null;
}

export async function countAllReviews(): Promise<number> {
  const { rows } = await query<{ n: string }>('SELECT COUNT(*)::text AS n FROM reviews');
  return Number(rows[0]?.n ?? 0);
}

export async function listEnrichedReviews(): Promise<{
  reviews: EnrichedReview[];
  meta: StoreMeta;
  properties: PropertyConfig[];
}> {
  const demoFilter = await activeIsDemoFilter();
  const reviewSql =
    demoFilter === null
      ? 'SELECT * FROM reviews ORDER BY submitted_at DESC, id ASC'
      : demoFilter
        ? 'SELECT * FROM reviews WHERE is_demo = true ORDER BY submitted_at DESC, id ASC'
        : 'SELECT * FROM reviews WHERE is_demo = false ORDER BY submitted_at DESC, id ASC';

  const [reviewResult, meta, properties] = await Promise.all([
    query<ReviewRow>(reviewSql),
    computeStoreMeta(),
    listActiveProperties(),
  ]);

  const ids = reviewResult.rows.map((r) => r.id);
  const [sentimentResult, aspectResult] = await Promise.all([
    ids.length
      ? query<SentimentRow>(
          'SELECT * FROM sentiment_analyses WHERE review_id = ANY($1::text[])',
          [ids]
        )
      : Promise.resolve({ rows: [] as SentimentRow[] }),
    ids.length
      ? query<AspectRow>(
          `SELECT review_id, aspect, sentiment, confidence, snippet
           FROM aspect_analyses WHERE review_id = ANY($1::text[])`,
          [ids]
        )
      : Promise.resolve({ rows: [] as AspectRow[] }),
  ]);

  return {
    reviews: enrichReviews(reviewResult.rows, sentimentResult.rows, aspectResult.rows),
    meta,
    properties,
  };
}

export async function listReviewRecords(opts?: {
  /** When set, restrict to demo or live rows only. */
  isDemo?: boolean;
}): Promise<ReviewRecord[]> {
  if (opts?.isDemo === undefined) {
    const { rows } = await query<ReviewRow>(
      'SELECT * FROM reviews ORDER BY submitted_at DESC, id ASC'
    );
    return rows.map(mapReviewRow);
  }
  const { rows } = await query<ReviewRow>(
    'SELECT * FROM reviews WHERE is_demo = $1 ORDER BY submitted_at DESC, id ASC',
    [opts.isDemo]
  );
  return rows.map(mapReviewRow);
}

export async function clearAllReviews(client?: PoolClient): Promise<void> {
  const run = async (c: PoolClient) => {
    await c.query('DELETE FROM ai_insights');
    await c.query('DELETE FROM aspect_analyses');
    await c.query('DELETE FROM sentiment_analyses');
    await c.query('DELETE FROM reviews');
  };

  if (client) {
    await run(client);
    return;
  }

  await withTransaction(run);
}

/** Delete reviews (and analyses) for specific properties only — keeps other hotels intact. */
export async function clearReviewsForProperties(
  propertyIds: string[],
  client?: PoolClient
): Promise<number> {
  const ids = [...new Set(propertyIds.filter(Boolean))];
  if (!ids.length) return 0;

  const run = async (c: PoolClient) => {
    const result = await c.query(
      `DELETE FROM reviews WHERE property_id = ANY($1::text[]) RETURNING id`,
      [ids]
    );
    return result.rowCount ?? 0;
  };

  if (client) return run(client);
  return withTransaction(run);
}

export async function replaceWithDemoReviews(
  reviews: ReviewRecord[]
): Promise<{ meta: StoreMeta; reviewCount: number }> {
  const analyses = analyzeReviews(reviews);

  await withTransaction(async (client) => {
    await clearAllReviews(client);
    // Drop official live score snapshots so demo never mixes with genuine scores.
    await client.query('DELETE FROM booking_property_scores');
    // Reset incremental cursors so the next LIVE sync re-fetches a full history.
    await client.query('DELETE FROM booking_sync_cursors');
    await client.query(
      `UPDATE properties SET
         last_sync_at = NULL,
         last_sync_status = NULL,
         last_sync_error = NULL,
         last_score_sync_at = NULL,
         last_score_sync_status = NULL,
         last_score_sync_error = NULL`
    );
    for (const review of reviews) {
      await insertReview(client, {
        ...review,
        source: 'Booking.com',
        isDemo: true,
      });
    }
    for (const analysis of analyses) {
      await upsertAnalysis(client, analysis);
    }
    await setDemoDataSource(client);
    await client.query(
      `INSERT INTO app_meta (key, value, updated_at)
       VALUES ('last_seed', $1::jsonb, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [JSON.stringify({ reviewCount: reviews.length, at: new Date().toISOString() })]
    );
  });

  await clearAiInsights();
  const meta = await computeStoreMeta();
  return { meta, reviewCount: reviews.length };
}

export async function importReviewRecords(
  incoming: ReviewRecord[],
  opts?: { replaceDemo?: boolean; replacePropertyIds?: string[] }
): Promise<{ report: ImportReport; meta: StoreMeta }> {
  const report: ImportReport = {
    imported: 0,
    skipped: 0,
    duplicates: 0,
    failed: 0,
    errors: [],
  };

  const existing = await listReviewRecords();
  const metaBefore = await computeStoreMeta();
  const replacePropertyIds = [
    ...new Set((opts?.replacePropertyIds ?? []).filter((id) => Boolean(id))),
  ];
  const replacePropertySet = new Set(replacePropertyIds);

  let base = existing;
  if (opts?.replaceDemo && metaBefore.isDemo) {
    base = [];
  } else if (replacePropertySet.size > 0) {
    base = existing.filter((r) => !replacePropertySet.has(r.propertyId));
  }

  const existingKeys = new Set(base.map(dedupeKey));
  const existingIds = new Set(base.map((r) => r.id));
  const toAdd: ReviewRecord[] = [];

  incoming.forEach((row, idx) => {
    try {
      if (!row.id || !row.propertyId || !row.text?.trim()) {
        report.failed++;
        report.errors.push({ row: idx + 1, message: 'Missing id, propertyId, or text' });
        return;
      }
      if (existingIds.has(row.id) || existingKeys.has(dedupeKey(row))) {
        report.duplicates++;
        report.skipped++;
        return;
      }
      existingKeys.add(dedupeKey(row));
      existingIds.add(row.id);
      toAdd.push(row);
      report.imported++;
    } catch (e) {
      report.failed++;
      report.errors.push({
        row: idx + 1,
        message: e instanceof Error ? e.message : 'Unknown import error',
      });
    }
  });

  const analyses = analyzeReviews(toAdd);

  await withTransaction(async (client) => {
    if (opts?.replaceDemo && metaBefore.isDemo) {
      await clearAllReviews(client);
    } else if (replacePropertySet.size > 0) {
      await clearReviewsForProperties([...replacePropertySet], client);
    }

    for (const review of toAdd) {
      await insertReview(client, review);
    }
    for (const analysis of analyses) {
      await upsertAnalysis(client, analysis);
    }
  });

  if (report.imported > 0) {
    await clearAiInsights();
  }

  const meta = await computeStoreMeta();
  return { report, meta };
}

export async function reanalyzeAllReviews(): Promise<number> {
  const reviews = await listReviewRecords();
  const analyses = analyzeReviews(reviews);

  await withTransaction(async (client) => {
    await client.query('DELETE FROM aspect_analyses');
    await client.query('DELETE FROM sentiment_analyses');
    for (const analysis of analyses) {
      await upsertAnalysis(client, analysis);
    }
  });

  return analyses.length;
}

/**
 * Transactional batch upsert for authorised Booking.com sync.
 * Dedupes on source_review_id + property_id; updates changed rows only;
 * analyses only new/updated reviews; rolls back the whole batch on failure.
 */
export async function upsertSyncedReviews(
  incoming: ReviewRecord[],
  opts?: { replaceDemo?: boolean }
): Promise<{ report: ImportReport; meta: StoreMeta; changed: boolean }> {
  const report: ImportReport = {
    imported: 0,
    skipped: 0,
    duplicates: 0,
    failed: 0,
    updated: 0,
    errors: [],
  };

  const existing = await listReviewRecords();
  const metaBefore = await computeStoreMeta();

  let base = existing;
  if (opts?.replaceDemo && metaBefore.isDemo) {
    base = [];
  }

  const bySource = new Map<string, ReviewRecord>();
  for (const row of base) {
    if (row.sourceReviewId) {
      bySource.set(`${row.propertyId}::${row.sourceReviewId}`, row);
    }
  }

  const toAdd: ReviewRecord[] = [];
  const toUpdate: ReviewRecord[] = [];

  incoming.forEach((row, idx) => {
    try {
      if (!row.id || !row.propertyId || !row.text?.trim() || !row.sourceReviewId) {
        report.failed++;
        report.errors.push({
          row: idx + 1,
          message: 'Missing id, propertyId, sourceReviewId, or text',
        });
        return;
      }

      const key = `${row.propertyId}::${row.sourceReviewId}`;
      const prev = bySource.get(key);
      if (!prev) {
        bySource.set(key, row);
        toAdd.push(row);
        report.imported++;
        return;
      }

      if (contentFingerprint(prev) === contentFingerprint(row)) {
        report.duplicates++;
        report.skipped++;
        return;
      }

      toUpdate.push({ ...row, id: prev.id });
      bySource.set(key, row);
      report.updated = (report.updated ?? 0) + 1;
    } catch (e) {
      report.failed++;
      report.errors.push({
        row: idx + 1,
        message: e instanceof Error ? e.message : 'Unknown sync import error',
      });
    }
  });

  const changed = toAdd.length > 0 || toUpdate.length > 0;
  const analyses = analyzeReviews([...toAdd, ...toUpdate]);

  await withTransaction(async (client) => {
    if (opts?.replaceDemo && metaBefore.isDemo) {
      await clearAllReviews(client);
    }

    for (const review of toAdd) {
      await insertReview(client, review);
    }
    for (const review of toUpdate) {
      await updateReviewBySourceId(client, review);
    }
    for (const analysis of analyses) {
      await upsertAnalysis(client, analysis);
    }
  });

  const meta = await computeStoreMeta();
  return { report, meta, changed };
}

import type { DashboardFilters, EnrichedReview, SortDir, SortKey } from '@/lib/types/reviews';
import { query } from '@/lib/db/pool';
import {
  enrichReviews,
  type AspectRow,
  type ReviewRow,
  type SentimentRow,
} from '@/lib/db/mappers';

export type ReviewQueryResult = {
  reviews: EnrichedReview[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

type WhereBuilt = {
  whereSql: string;
  params: unknown[];
};

function endOfDayIso(dateOnly: string): string {
  const d = new Date(dateOnly);
  if (Number.isNaN(d.getTime())) return dateOnly;
  d.setHours(23, 59, 59, 999);
  return d.toISOString();
}

export type ReviewWhereOptions = {
  /**
   * Strict data-source separation:
   * - true  → DEMO corpus only
   * - false → LIVE (genuine) corpus only
   * - null/undefined → no is_demo constraint (internal/admin only)
   */
  isDemo?: boolean | null;
};

/** Build parameterized WHERE for review listing / analytics filtering. */
export function buildReviewWhere(
  filters: DashboardFilters,
  opts?: ReviewWhereOptions
): WhereBuilt {
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (opts?.isDemo === true) {
    clauses.push('r.is_demo = true');
  } else if (opts?.isDemo === false) {
    clauses.push('r.is_demo = false');
  }

  if (filters.propertyId && filters.propertyId !== 'all') {
    params.push(filters.propertyId);
    clauses.push(`r.property_id = $${params.length}`);
  }

  if (filters.dateFrom) {
    params.push(new Date(filters.dateFrom).toISOString());
    clauses.push(`r.submitted_at >= $${params.length}::timestamptz`);
  }

  if (filters.dateTo) {
    params.push(endOfDayIso(filters.dateTo));
    clauses.push(`r.submitted_at <= $${params.length}::timestamptz`);
  }

  if (filters.sentiment && filters.sentiment !== 'all') {
    params.push(filters.sentiment);
    clauses.push(
      `EXISTS (SELECT 1 FROM sentiment_analyses s WHERE s.review_id = r.id AND s.sentiment = $${params.length})`
    );
  }

  if (filters.minRating > 0) {
    params.push(filters.minRating);
    clauses.push(`r.rating IS NOT NULL AND r.rating >= $${params.length}`);
  }

  if (filters.maxRating < 10) {
    params.push(filters.maxRating);
    clauses.push(`r.rating IS NOT NULL AND r.rating <= $${params.length}`);
  }

  if (filters.aspect && filters.aspect !== 'all') {
    params.push(filters.aspect);
    clauses.push(
      `EXISTS (SELECT 1 FROM aspect_analyses a WHERE a.review_id = r.id AND a.aspect = $${params.length})`
    );
  }

  const q = filters.search.trim();
  if (q) {
    params.push(`%${q}%`);
    const i = params.length;
    clauses.push(
      `(r.text ILIKE $${i} OR COALESCE(r.positive_text, '') ILIKE $${i} OR COALESCE(r.negative_text, '') ILIKE $${i} OR COALESCE(r.reviewer_name, '') ILIKE $${i})`
    );
  }

  return {
    whereSql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
  };
}

function orderClause(sort: SortKey, dir: SortDir): string {
  const d = dir === 'asc' ? 'ASC' : 'DESC';
  switch (sort) {
    case 'rating':
      return `r.rating ${d} NULLS LAST, r.submitted_at DESC, r.id ASC`;
    case 'sentiment':
      return `CASE s.sentiment WHEN 'negative' THEN 0 WHEN 'neutral' THEN 1 WHEN 'positive' THEN 2 ELSE -1 END ${d}, r.submitted_at DESC, r.id ASC`;
    case 'property':
      return `p.name ${d}, r.submitted_at DESC, r.id ASC`;
    case 'date':
    default:
      return `r.submitted_at ${d}, r.id ASC`;
  }
}

async function loadAnalysesForIds(ids: string[]): Promise<{
  sentiments: SentimentRow[];
  aspects: AspectRow[];
}> {
  if (ids.length === 0) return { sentiments: [], aspects: [] };

  const [sentimentResult, aspectResult] = await Promise.all([
    query<SentimentRow>('SELECT * FROM sentiment_analyses WHERE review_id = ANY($1::text[])', [
      ids,
    ]),
    query<AspectRow>(
      'SELECT review_id, aspect, sentiment, confidence, snippet FROM aspect_analyses WHERE review_id = ANY($1::text[])',
      [ids]
    ),
  ]);

  return { sentiments: sentimentResult.rows, aspects: aspectResult.rows };
}

export async function countMatchingReviews(
  filters: DashboardFilters,
  opts?: ReviewWhereOptions
): Promise<number> {
  const { whereSql, params } = buildReviewWhere(filters, opts);
  const { rows } = await query<{ n: string }>(
    `SELECT COUNT(*)::text AS n FROM reviews r ${whereSql}`,
    params
  );
  return Number(rows[0]?.n ?? 0);
}

export async function listFilteredEnrichedReviews(
  filters: DashboardFilters,
  opts?: ReviewWhereOptions
): Promise<EnrichedReview[]> {
  const { whereSql, params } = buildReviewWhere(filters, opts);
  const { rows } = await query<ReviewRow>(
    `SELECT r.* FROM reviews r ${whereSql} ORDER BY r.submitted_at DESC, r.id ASC`,
    params
  );
  const ids = rows.map((r) => r.id);
  const { sentiments, aspects } = await loadAnalysesForIds(ids);
  return enrichReviews(rows, sentiments, aspects);
}

export async function listPaginatedEnrichedReviews(opts: {
  filters: DashboardFilters;
  page: number;
  pageSize: number;
  sort: SortKey;
  dir: SortDir;
  isDemo?: boolean | null;
}): Promise<ReviewQueryResult> {
  const page = Math.max(1, opts.page);
  const pageSize = Math.min(100, Math.max(1, opts.pageSize));
  const { whereSql, params } = buildReviewWhere(opts.filters, {
    isDemo: opts.isDemo,
  });

  const countResult = await query<{ n: string }>(
    `SELECT COUNT(*)::text AS n FROM reviews r ${whereSql}`,
    params
  );
  const total = Number(countResult.rows[0]?.n ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const offset = (page - 1) * pageSize;

  const listParams = [...params, pageSize, offset];
  const limitIdx = params.length + 1;
  const offsetIdx = params.length + 2;

  const needsSentimentJoin = opts.sort === 'sentiment';
  const needsPropertyJoin = opts.sort === 'property';

  const { rows } = await query<ReviewRow>(
    `SELECT r.*
     FROM reviews r
     ${needsSentimentJoin ? 'LEFT JOIN sentiment_analyses s ON s.review_id = r.id' : ''}
     ${needsPropertyJoin ? 'LEFT JOIN properties p ON p.id = r.property_id' : ''}
     ${whereSql}
     ORDER BY ${orderClause(opts.sort, opts.dir)}
     LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
    listParams
  );

  const ids = rows.map((r) => r.id);
  const { sentiments, aspects } = await loadAnalysesForIds(ids);

  return {
    reviews: enrichReviews(rows, sentiments, aspects),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function getEnrichedReviewById(id: string): Promise<EnrichedReview | null> {
  const { rows } = await query<ReviewRow>('SELECT * FROM reviews WHERE id = $1', [id]);
  if (!rows[0]) return null;
  const { sentiments, aspects } = await loadAnalysesForIds([id]);
  return enrichReviews(rows, sentiments, aspects)[0] ?? null;
}

import type { PropertyConfig } from '@/data/properties';
import { ASPECT_BY_ID, ASPECT_TAXONOMY } from '@/lib/aspects/taxonomy';
import type {
  AspectId,
  DashboardFilters,
  EnrichedReview,
  SentimentLabel,
  SortDir,
  SortKey,
} from '@/lib/types/reviews';

function propertyLookup(properties?: PropertyConfig[]): Map<string, PropertyConfig> {
  return new Map((properties ?? []).map((p) => [p.id, p]));
}

/** Review-weighted portfolio average. Missing ratings excluded from denominator. */
export function averageRating(reviews: EnrichedReview[]): number | null {
  const vals = reviews.map((r) => r.rating).filter((n): n is number => n != null && !Number.isNaN(n));
  if (!vals.length) return null;
  return +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2);
}

/** Monday 00:00:00.000 UTC of the ISO week containing `ref`. */
export function startOfIsoWeekUtc(ref: Date): Date {
  const d = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate()));
  const day = d.getUTCDay(); // 0 Sun … 6 Sat
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d;
}

export function addDaysUtc(d: Date, days: number): Date {
  const out = new Date(d.getTime());
  out.setUTCDate(out.getUTCDate() + days);
  return out;
}

export function isoDateUtc(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Half-open interval [startInclusive, endExclusive). */
export function reviewsInRange(
  reviews: EnrichedReview[],
  startInclusive: Date,
  endExclusive: Date
): EnrichedReview[] {
  const t0 = startInclusive.getTime();
  const t1 = endExclusive.getTime();
  return reviews.filter((r) => {
    const t = new Date(r.submittedAt).getTime();
    return !Number.isNaN(t) && t >= t0 && t < t1;
  });
}

export type WeekBucketStats = {
  weekStart: string;
  weekEnd: string;
  avgRating: number | null;
  count: number;
};

export type WeekOverWeekRating = {
  current: WeekBucketStats;
  previous: WeekBucketStats;
  /** current.avg − previous.avg; null if either side lacks rated reviews */
  delta: number | null;
  /** Relative % change vs previous week average */
  deltaPct: number | null;
};

/**
 * Calendar ISO-week (Mon–Sun, UTC) average rating for the current week vs the previous week.
 * Pass reviews already scoped by property/sentiment/etc., but typically without a date filter
 * so the rolling calendar windows are populated.
 */
export function weekOverWeekRating(
  reviews: EnrichedReview[],
  now: Date = new Date()
): WeekOverWeekRating {
  const currentStart = startOfIsoWeekUtc(now);
  const nextStart = addDaysUtc(currentStart, 7);
  const previousStart = addDaysUtc(currentStart, -7);

  const currentReviews = reviewsInRange(reviews, currentStart, nextStart);
  const previousReviews = reviewsInRange(reviews, previousStart, currentStart);

  const current: WeekBucketStats = {
    weekStart: isoDateUtc(currentStart),
    weekEnd: isoDateUtc(addDaysUtc(nextStart, -1)),
    avgRating: averageRating(currentReviews),
    count: currentReviews.length,
  };
  const previous: WeekBucketStats = {
    weekStart: isoDateUtc(previousStart),
    weekEnd: isoDateUtc(addDaysUtc(currentStart, -1)),
    avgRating: averageRating(previousReviews),
    count: previousReviews.length,
  };

  const delta =
    current.avgRating != null && previous.avgRating != null
      ? +(current.avgRating - previous.avgRating).toFixed(2)
      : null;
  const deltaPct =
    delta != null && previous.avgRating != null && previous.avgRating !== 0
      ? +((delta / previous.avgRating) * 100).toFixed(1)
      : null;

  return { current, previous, delta, deltaPct };
}

/** Share of negative reviews that mention a given aspect (ops-friendly insight %). */
export function negativeAspectShare(
  reviews: EnrichedReview[],
  aspectId: AspectId
): {
  aspect: AspectId;
  aspectLabel: string;
  pct: number | null;
  negativeCount: number;
  mentionCount: number;
} {
  const negative = reviews.filter((r) => r.analysis?.sentiment === 'negative');
  const mentionCount = negative.filter((r) =>
    (r.analysis?.aspects ?? []).some((a) => a.aspect === aspectId)
  ).length;
  const negativeCount = negative.length;
  return {
    aspect: aspectId,
    aspectLabel: ASPECT_BY_ID[aspectId]?.label ?? aspectId,
    pct: negativeCount ? +((mentionCount / negativeCount) * 100).toFixed(1) : null,
    negativeCount,
    mentionCount,
  };
}

export function sentimentCounts(reviews: EnrichedReview[]): Record<SentimentLabel, number> {
  const counts: Record<SentimentLabel, number> = { positive: 0, neutral: 0, negative: 0 };
  for (const r of reviews) {
    const s = r.analysis?.sentiment;
    if (s) counts[s]++;
  }
  return counts;
}

/** Denominator = reviews with analysis. */
export function sentimentPercentages(reviews: EnrichedReview[]): Record<SentimentLabel, number> | null {
  const analysed = reviews.filter((r) => r.analysis);
  if (!analysed.length) return null;
  const c = sentimentCounts(analysed);
  const total = analysed.length;
  return {
    positive: +((c.positive / total) * 100).toFixed(1),
    neutral: +((c.neutral / total) * 100).toFixed(1),
    negative: +((c.negative / total) * 100).toFixed(1),
  };
}

export function ratingDistribution(reviews: EnrichedReview[], scaleMax = 10): { bucket: string; count: number }[] {
  const buckets = Array.from({ length: scaleMax }, (_, i) => ({ bucket: String(i + 1), count: 0 }));
  for (const r of reviews) {
    if (r.rating == null) continue;
    const idx = Math.min(scaleMax, Math.max(1, Math.round(r.rating))) - 1;
    buckets[idx].count++;
  }
  return buckets;
}

function monthKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'unknown';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function timeseriesRating(reviews: EnrichedReview[]): { period: string; avg: number | null; count: number }[] {
  const map = new Map<string, number[]>();
  for (const r of reviews) {
    const key = monthKey(r.submittedAt);
    if (!map.has(key)) map.set(key, []);
    if (r.rating != null) map.get(key)!.push(r.rating);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, vals]) => ({
      period,
      avg: vals.length ? +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2) : null,
      count: vals.length,
    }));
}

export function timeseriesSentiment(
  reviews: EnrichedReview[]
): { period: string; positive: number; neutral: number; negative: number; total: number }[] {
  const map = new Map<string, Record<SentimentLabel, number>>();
  for (const r of reviews) {
    const s = r.analysis?.sentiment;
    if (!s) continue;
    const key = monthKey(r.submittedAt);
    const row = map.get(key) ?? { positive: 0, neutral: 0, negative: 0 };
    row[s]++;
    map.set(key, row);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, row]) => ({
      period,
      ...row,
      total: row.positive + row.neutral + row.negative,
    }));
}

export type AspectStats = {
  aspect: AspectId;
  label: string;
  mentionCount: number;
  positive: number;
  neutral: number;
  negative: number;
  examples: { reviewId: string; snippet: string; sentiment: SentimentLabel }[];
  byMonth: Record<string, number>;
};

/** Aspect mention counts — one count per aspect per review (not keyword frequency). */
export function aspectStats(reviews: EnrichedReview[], maxExamples = 3): AspectStats[] {
  const buckets = new Map<AspectId, AspectStats>();
  for (const def of ASPECT_TAXONOMY) {
    buckets.set(def.id, {
      aspect: def.id,
      label: def.label,
      mentionCount: 0,
      positive: 0,
      neutral: 0,
      negative: 0,
      examples: [],
      byMonth: {},
    });
  }

  for (const r of reviews) {
    const aspects = r.analysis?.aspects ?? [];
    const seen = new Set<AspectId>();
    for (const a of aspects) {
      if (seen.has(a.aspect)) continue;
      seen.add(a.aspect);
      const b = buckets.get(a.aspect);
      if (!b) continue;
      b.mentionCount++;
      b[a.sentiment]++;
      const mk = monthKey(r.submittedAt);
      b.byMonth[mk] = (b.byMonth[mk] ?? 0) + 1;
      if (b.examples.length < maxExamples) {
        b.examples.push({ reviewId: r.id, snippet: a.snippet, sentiment: a.sentiment });
      }
    }
  }

  return Array.from(buckets.values()).sort((a, b) => b.mentionCount - a.mentionCount);
}

export type PropertyComparisonRow = {
  propertyId: string;
  name: string;
  shortName: string;
  color: string;
  reviewCount: number;
  avgRating: number | null;
  sentiment: Record<SentimentLabel, number>;
  sentimentPct: Record<SentimentLabel, number> | null;
  topPositiveAspect: string | null;
  topNegativeAspect: string | null;
  insufficientData: boolean;
};

const MIN_REVIEWS_FOR_RANKING = 3;

/**
 * Pick distinct strength / weakness themes.
 * Avoids the same aspect winning both columns when another theme exists.
 */
export function pickAspectStrengthWeakness(aspects: AspectStats[]): {
  strength: AspectStats | null;
  weakness: AspectStats | null;
  topPositiveAspect: string | null;
  topNegativeAspect: string | null;
} {
  const mentioned = aspects.filter((a) => a.mentionCount > 0);
  if (!mentioned.length) {
    return {
      strength: null,
      weakness: null,
      topPositiveAspect: null,
      topNegativeAspect: null,
    };
  }

  const byStrength = [...mentioned].sort(
    (a, b) =>
      b.positive - b.negative - (a.positive - a.negative) ||
      b.positive - a.positive ||
      b.mentionCount - a.mentionCount
  );
  const byWeakness = [...mentioned].sort(
    (a, b) =>
      b.negative - b.positive - (a.negative - a.positive) ||
      b.negative - a.negative ||
      b.mentionCount - a.mentionCount
  );

  const strength =
    byStrength.find((a) => a.positive > a.negative) ??
    byStrength.find((a) => a.positive > 0) ??
    null;

  const weakness =
    byWeakness.find((a) => a.aspect !== strength?.aspect && a.negative > a.positive) ??
    byWeakness.find((a) => a.aspect !== strength?.aspect && a.negative > 0) ??
    null;

  return {
    strength,
    weakness,
    topPositiveAspect: strength?.label ?? null,
    topNegativeAspect: weakness?.label ?? null,
  };
}

export function propertyComparison(
  reviews: EnrichedReview[],
  propertyIds: string[],
  properties?: PropertyConfig[]
): PropertyComparisonRow[] {
  const byId = propertyLookup(properties);
  return propertyIds.map((propertyId) => {
    const subset = reviews.filter((r) => r.propertyId === propertyId);
    const meta = byId.get(propertyId);
    const sentiment = sentimentCounts(subset);
    const aspects = aspectStats(subset);
    const { topPositiveAspect, topNegativeAspect } = pickAspectStrengthWeakness(aspects);
    return {
      propertyId,
      name: meta?.name ?? propertyId,
      shortName: meta?.shortName ?? propertyId,
      color: meta?.color ?? '#6366f1',
      reviewCount: subset.length,
      avgRating: averageRating(subset),
      sentiment,
      sentimentPct: sentimentPercentages(subset),
      topPositiveAspect,
      topNegativeAspect,
      insufficientData: subset.length < MIN_REVIEWS_FOR_RANKING,
    };
  });
}

export function applyFilters(reviews: EnrichedReview[], f: DashboardFilters): EnrichedReview[] {
  const q = f.search.trim().toLowerCase();
  return reviews.filter((r) => {
    if (f.propertyId !== 'all' && r.propertyId !== f.propertyId) return false;

    if (f.dateFrom) {
      const from = new Date(f.dateFrom);
      if (new Date(r.submittedAt) < from) return false;
    }
    if (f.dateTo) {
      const to = new Date(f.dateTo);
      to.setHours(23, 59, 59, 999);
      if (new Date(r.submittedAt) > to) return false;
    }

    if (f.sentiment !== 'all') {
      if (r.analysis?.sentiment !== f.sentiment) return false;
    }

    if (f.minRating > 0) {
      if (r.rating == null || r.rating < f.minRating) return false;
    }
    if (f.maxRating < 10) {
      if (r.rating == null || r.rating > f.maxRating) return false;
    }

    if (f.aspect !== 'all') {
      const has = (r.analysis?.aspects ?? []).some((a) => a.aspect === f.aspect);
      if (!has) return false;
    }

    if (q) {
      const hay = [r.text, r.positiveText, r.negativeText, r.reviewerName]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });
}

export function sortReviews(
  reviews: EnrichedReview[],
  key: SortKey,
  dir: SortDir,
  properties?: PropertyConfig[]
): EnrichedReview[] {
  const mul = dir === 'asc' ? 1 : -1;
  const byId = propertyLookup(properties);
  return [...reviews].sort((a, b) => {
    switch (key) {
      case 'date':
        return mul * (new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime());
      case 'rating':
        return mul * ((a.rating ?? -1) - (b.rating ?? -1));
      case 'sentiment': {
        const order = { negative: 0, neutral: 1, positive: 2 } as const;
        const sa = a.analysis?.sentiment ? order[a.analysis.sentiment] : -1;
        const sb = b.analysis?.sentiment ? order[b.analysis.sentiment] : -1;
        return mul * (sa - sb);
      }
      case 'property': {
        const na = byId.get(a.propertyId)?.name ?? a.propertyId;
        const nb = byId.get(b.propertyId)?.name ?? b.propertyId;
        return mul * na.localeCompare(nb);
      }
      default:
        return 0;
    }
  });
}

export function defaultFilters(): DashboardFilters {
  return {
    propertyId: 'all',
    dateFrom: '',
    dateTo: '',
    sentiment: 'all',
    minRating: 0,
    maxRating: 10,
    aspect: 'all',
    search: '',
  };
}

export function aspectLabel(id: AspectId): string {
  return ASPECT_BY_ID[id]?.label ?? id;
}

export type AspectChartRow = {
  name: string;
  positive: number;
  neutral: number;
  negative: number;
};

export type AspectViewItem = {
  aspect: AspectId;
  label: string;
  mentionCount: number;
  positive: number;
  neutral: number;
  negative: number;
  examples: AspectStats['examples'];
};

/** Pre-ranked aspect payloads for UI — no client-side sorting/filtering required. */
export function buildAspectViews(
  aspects: AspectStats[],
  opts?: { chartLimit?: number; listLimit?: number; evidenceLimit?: number }
): {
  chart: AspectChartRow[];
  mostPositive: AspectViewItem[];
  mostNegative: AspectViewItem[];
  evidence: AspectViewItem[];
} {
  const chartLimit = opts?.chartLimit ?? 8;
  const listLimit = opts?.listLimit ?? 5;
  const evidenceLimit = opts?.evidenceLimit ?? 6;

  const toItem = (a: AspectStats): AspectViewItem => ({
    aspect: a.aspect,
    label: a.label,
    mentionCount: a.mentionCount,
    positive: a.positive,
    neutral: a.neutral,
    negative: a.negative,
    examples: a.examples,
  });

  const mentioned = aspects.filter((a) => a.mentionCount > 0);

  return {
    chart: mentioned.slice(0, chartLimit).map((a) => ({
      name: a.label,
      positive: a.positive,
      neutral: a.neutral,
      negative: a.negative,
    })),
    mostPositive: [...mentioned]
      .filter((a) => a.positive > 0)
      .sort((a, b) => b.positive - a.positive)
      .slice(0, listLimit)
      .map(toItem),
    mostNegative: [...mentioned]
      .filter((a) => a.negative > 0)
      .sort((a, b) => b.negative - a.negative)
      .slice(0, listLimit)
      .map(toItem),
    evidence: mentioned.slice(0, evidenceLimit).map(toItem),
  };
}

export type ComparisonChartRow = {
  name: string;
  reviews: number;
  avg: number | null;
};

/** Chart-ready comparison series derived on the server. */
export function buildComparisonCharts(rows: PropertyComparisonRow[]): {
  volume: ComparisonChartRow[];
} {
  return {
    volume: rows.map((r) => ({
      name: r.shortName,
      reviews: r.reviewCount,
      avg: r.avgRating,
    })),
  };
}

export { MIN_REVIEWS_FOR_RANKING };

import { ASPECT_TAXONOMY } from '@/lib/aspects/taxonomy';
import {
  aspectStats,
  averageRating,
  negativeAspectShare,
  pickAspectStrengthWeakness,
  propertyComparison,
  reviewsInRange,
  sentimentCounts,
  sentimentPercentages,
  startOfIsoWeekUtc,
  addDaysUtc,
} from '@/lib/analytics/compute';
import type { PropertyConfig } from '@/data/properties';
import type { EnrichedReview } from '@/lib/types/reviews';

export type InsightItem = {
  id: string;
  title: string;
  body: string;
  kind: 'positive' | 'negative' | 'change' | 'comparison' | 'recommendation';
  evidenceReviewIds: string[];
  sampleSize: number;
  caveat: string | null;
};

export type InsightsPayload = {
  generatedAt: string;
  scope: {
    propertyId: string;
    propertyLabel: string;
    dateFrom: string | null;
    dateTo: string | null;
  };
  aiGenerated: boolean;
  aiAvailable: boolean;
  aiSummary: string | null;
  items: InsightItem[];
  deterministicFallback: boolean;
};

export type InsightGenerateOptions = {
  /** Reviews for calendar-week insights (typically date-filter cleared). */
  weekCorpus?: EnrichedReview[];
  now?: Date;
};

function evidenceForAspect(
  reviews: EnrichedReview[],
  aspectId: string,
  sentiment: 'positive' | 'negative',
  limit = 3
): string[] {
  const ids: string[] = [];
  for (const r of reviews) {
    const hit = (r.analysis?.aspects ?? []).find(
      (a) => a.aspect === aspectId && a.sentiment === sentiment
    );
    if (hit) ids.push(r.id);
    if (ids.length >= limit) break;
  }
  return ids;
}

function pushWeeklyNegativeAspectInsight(
  items: InsightItem[],
  weekCorpus: EnrichedReview[],
  now: Date
): void {
  const weekStart = startOfIsoWeekUtc(now);
  const weekEnd = addDaysUtc(weekStart, 7);
  const weekReviews = reviewsInRange(weekCorpus, weekStart, weekEnd);
  if (weekReviews.length === 0) return;

  const shares = ASPECT_TAXONOMY.map((def) => negativeAspectShare(weekReviews, def.id))
    .filter((s) => s.mentionCount > 0 && s.pct != null)
    .sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0) || b.mentionCount - a.mentionCount);

  const top = shares[0];
  if (!top || top.negativeCount < 1 || top.pct == null) return;

  items.push({
    id: 'weekly-negative-aspect',
    title: 'This week’s top negative theme',
    body: `${top.pct}% of negative reviews this week mentioned ${top.aspectLabel.toLowerCase()}-related issues (${top.mentionCount} of ${top.negativeCount}).`,
    kind: 'negative',
    evidenceReviewIds: evidenceForAspect(weekReviews, top.aspect, 'negative', 5),
    sampleSize: weekReviews.length,
    caveat:
      top.negativeCount < 3
        ? 'Small negative sample this week — treat as directional only.'
        : null,
  });
}

/** Deterministic, evidence-backed insights from aggregates — always available. */
export function generateDeterministicInsights(
  reviews: EnrichedReview[],
  scope: InsightsPayload['scope'],
  properties?: PropertyConfig[],
  opts?: InsightGenerateOptions
): InsightItem[] {
  const items: InsightItem[] = [];
  const n = reviews.length;
  const small = n < 5;
  const now = opts?.now ?? new Date();

  if (n === 0) {
    return [
      {
        id: 'empty',
        title: 'No reviews in scope',
        body: 'There are no reviews for the selected property and date range. Insights will appear once reviews are loaded.',
        kind: 'change',
        evidenceReviewIds: [],
        sampleSize: 0,
        caveat: 'Insufficient data',
      },
    ];
  }

  const aspects = aspectStats(reviews, 5);
  const { strength: topPos, weakness: topNeg } = pickAspectStrengthWeakness(aspects);
  const sent = sentimentCounts(reviews);
  const pct = sentimentPercentages(reviews);
  const analysedCount = reviews.filter((r) => r.analysis).length;
  const avg = averageRating(reviews);

  if (topPos) {
    items.push({
      id: 'main-positive',
      title: 'Main positive theme',
      body: `${topPos.label} is the strongest positive theme (${topPos.positive} positive mention${topPos.positive === 1 ? '' : 's'} across ${topPos.mentionCount} reviews mentioning this aspect).`,
      kind: 'positive',
      evidenceReviewIds: evidenceForAspect(reviews, topPos.aspect, 'positive'),
      sampleSize: n,
      caveat: small ? 'Small sample — treat as directional only.' : null,
    });
  }

  if (topNeg) {
    items.push({
      id: 'main-negative',
      title: 'Main negative theme',
      body: `${topNeg.label} attracts the most negative feedback (${topNeg.negative} negative mention${topNeg.negative === 1 ? '' : 's'}). This is a recurring guest complaint area in the selected period.`,
      kind: 'negative',
      evidenceReviewIds: evidenceForAspect(reviews, topNeg.aspect, 'negative'),
      sampleSize: n,
      caveat: small ? 'Small sample — treat as directional only.' : null,
    });
  }

  // Ops-facing % insight (brief example format). Prefer calendar current week when corpus provided.
  const weekCorpus = opts?.weekCorpus ?? reviews;
  pushWeeklyNegativeAspectInsight(items, weekCorpus, now);

  // Also surface % of negative reviews in the selected filter scope (not only this week).
  if (topNeg) {
    const share = negativeAspectShare(reviews, topNeg.aspect);
    if (share.pct != null && share.negativeCount >= 2) {
      items.push({
        id: 'negative-aspect-share',
        title: `${share.aspectLabel} in negative reviews`,
        body: `${share.pct}% of negative reviews in the selected period mentioned ${share.aspectLabel.toLowerCase()}-related issues (${share.mentionCount} of ${share.negativeCount}).`,
        kind: 'negative',
        evidenceReviewIds: evidenceForAspect(reviews, topNeg.aspect, 'negative', 5),
        sampleSize: n,
        caveat: share.negativeCount < 5 ? 'Small negative sample — directional only.' : null,
      });
    }
  }

  items.push({
    id: 'sentiment-overview',
    title: 'Sentiment overview',
    body: pct
      ? `Of ${analysedCount} analysed review${analysedCount === 1 ? '' : 's'} (from ${n} in scope), ${pct.positive}% are positive, ${pct.neutral}% neutral, and ${pct.negative}% negative` +
        (avg != null ? ` (review-weighted average rating ${avg}/10).` : '.')
      : `Sentiment analysis is missing for the current review set.`,
    kind: 'change',
    evidenceReviewIds: reviews.slice(0, 3).map((r) => r.id),
    sampleSize: n,
    caveat: null,
  });

  if (scope.propertyId === 'all') {
    const propertyIds = [
      ...new Set(reviews.map((r) => r.propertyId)),
      ...(properties ?? []).map((p) => p.id),
    ];
    const uniqueIds = [...new Set(propertyIds)];
    const rows = propertyComparison(reviews, uniqueIds, properties).sort(
      (a, b) => (b.avgRating ?? 0) - (a.avgRating ?? 0)
    );

    const ranked = rows.filter((r) => !r.insufficientData);
    if (ranked.length >= 2) {
      const best = ranked[0];
      const weakest = ranked[ranked.length - 1];
      items.push({
        id: 'property-diff',
        title: 'Property differences',
        body: `${best.shortName} leads on review-weighted average rating (${best.avgRating}/10, n=${best.reviewCount}) while ${weakest.shortName} is lower (${weakest.avgRating ?? '—'} /10, n=${weakest.reviewCount}). Low volume is not treated as poor performance when n is small.`,
        kind: 'comparison',
        evidenceReviewIds: reviews
          .filter((r) => r.propertyId === best.propertyId || r.propertyId === weakest.propertyId)
          .slice(0, 4)
          .map((r) => r.id),
        sampleSize: n,
        caveat: null,
      });
    } else {
      items.push({
        id: 'property-diff-insufficient',
        title: 'Property differences',
        body: 'Not enough reviews per property to rank differences reliably.',
        kind: 'comparison',
        evidenceReviewIds: [],
        sampleSize: n,
        caveat: 'Insufficient data for ranking',
      });
    }
  } else {
    const name = scope.propertyLabel;
    items.push({
      id: 'property-focus',
      title: `${name} focus`,
      body: `Scoped to ${name} with ${n} review${n === 1 ? '' : 's'} in the selected period` +
        (avg != null ? ` and an average rating of ${avg}/10.` : '.'),
      kind: 'comparison',
      evidenceReviewIds: reviews.slice(0, 3).map((r) => r.id),
      sampleSize: n,
      caveat: small ? 'Small sample for this property.' : null,
    });
  }

  if (topNeg && topNeg.negative >= 2) {
    items.push({
      id: 'recommendation',
      title: 'Suggested area to investigate',
      body: `Investigate ${topNeg.label.toLowerCase()} based on repeated negative mentions. Review the linked evidence before taking operational action — this dashboard does not assign tasks or claim root causes.`,
      kind: 'recommendation',
      evidenceReviewIds: evidenceForAspect(reviews, topNeg.aspect, 'negative', 5),
      sampleSize: n,
      caveat: 'Correlation only — not proof of causation.',
    });
  }

  void sent;

  return items;
}

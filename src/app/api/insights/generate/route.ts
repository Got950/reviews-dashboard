import {
  aspectStats,
  averageRating,
  buildAspectViews,
  isoDateUtc,
  sentimentCounts,
  startOfIsoWeekUtc,
} from '@/lib/analytics/compute';
import { generateAiInsightSummary, isAiConfigured } from '@/lib/ai-client';
import { clientKey, rateLimit, requireAppAccess } from '@/lib/api/access';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import {
  buildInsightScopeHash,
  getCachedAiInsight,
  reviewSetFingerprint,
  saveAiInsight,
} from '@/lib/db/insights';
import { queryFilteredReviews } from '@/lib/data/store';
import { generateDeterministicInsights, type InsightsPayload } from '@/lib/insights/generate';
import { tryParseFilters } from '@/lib/validation/filters';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const denied = requireAppAccess(req);
    if (denied) return denied;

    const limited = rateLimit(clientKey(req, 'insights'), 30, 60_000);
    if (limited) return limited;

    const body = await req.json().catch(() => ({}));
    const parsedFilters = tryParseFilters(body);
    if (!parsedFilters.ok) {
      return jsonError(parsedFilters.error, 400);
    }
    const filters = parsedFilters.data;

    const { reviews, meta, properties } = await queryFilteredReviews(filters);
    const propertyLabel =
      filters.propertyId === 'all'
        ? 'All properties'
        : properties.find((p) => p.id === filters.propertyId)?.name ?? filters.propertyId;

    const scope: InsightsPayload['scope'] = {
      propertyId: filters.propertyId,
      propertyLabel,
      dateFrom: filters.dateFrom || null,
      dateTo: filters.dateTo || null,
    };

    // Calendar-week insights ignore the date filter (same rule as overview WoW KPIs).
    const weekCorpus =
      !filters.dateFrom && !filters.dateTo
        ? reviews
        : (await queryFilteredReviews({ ...filters, dateFrom: '', dateTo: '' })).reviews;

    const fingerprint = reviewSetFingerprint(reviews);
    const weekStart = isoDateUtc(startOfIsoWeekUtc(new Date()));
    const scopeHash = buildInsightScopeHash({
      propertyId: filters.propertyId,
      dateFrom: scope.dateFrom,
      dateTo: scope.dateTo,
      sentiment: filters.sentiment,
      aspect: filters.aspect,
      search: filters.search,
      minRating: filters.minRating,
      maxRating: filters.maxRating,
      sampleSize: reviews.length,
      reviewFingerprint: fingerprint,
      weekStart,
    });

    const aspects = aspectStats(reviews);
    const aspectViews = buildAspectViews(aspects);

    const cached = await getCachedAiInsight(scopeHash);
    if (cached) {
      return Response.json({
        ...cached,
        aspectEvidence: aspectViews.evidence,
        dataMeta: meta,
        cacheHit: true,
      });
    }

    const items = generateDeterministicInsights(reviews, scope, properties, { weekCorpus });
    const aiAvailable = isAiConfigured();
    let aiSummary: string | null = null;

    if (aiAvailable) {
      aiSummary = await generateAiInsightSummary({
        scope: {
          propertyLabel,
          dateFrom: scope.dateFrom,
          dateTo: scope.dateTo,
          sampleSize: reviews.length,
        },
        aggregates: {
          avgRating: averageRating(reviews),
          sentiment: sentimentCounts(reviews),
          aspects: aspectViews.chart.map((a) => ({
            aspect: a.name,
            mentions: a.positive + a.neutral + a.negative,
            positive: a.positive,
            negative: a.negative,
          })),
        },
        evidenceIds: items.flatMap((i) => i.evidenceReviewIds).slice(0, 12),
      });
    }

    const payload: InsightsPayload = {
      generatedAt: new Date().toISOString(),
      scope,
      aiGenerated: Boolean(aiSummary),
      aiAvailable,
      aiSummary,
      items,
      deterministicFallback: !aiSummary,
    };

    try {
      await saveAiInsight(payload, reviews.length, scopeHash);
    } catch (persistErr) {
      console.warn('Failed to persist AI insight to PostgreSQL', persistErr);
    }

    return Response.json({
      ...payload,
      aspectEvidence: aspectViews.evidence,
      dataMeta: meta,
      cacheHit: false,
    });
  } catch (e: unknown) {
    if (e instanceof SyntaxError) {
      return jsonError('Invalid JSON body', 400);
    }
    return handleRouteError(e, 'Insights failed');
  }
}

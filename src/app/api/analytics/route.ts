import {
  aspectStats,
  averageRating,
  buildAspectViews,
  buildComparisonCharts,
  propertyComparison,
  ratingDistribution,
  sentimentCounts,
  sentimentPercentages,
  timeseriesRating,
  timeseriesSentiment,
  weekOverWeekRating,
} from '@/lib/analytics/compute';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import { queryFilteredReviews } from '@/lib/data/store';
import { parseAnalyticsQuery } from '@/lib/validation/filters';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const parsed = parseAnalyticsQuery(url.searchParams);
    if (!parsed.ok) {
      return jsonError(parsed.error, 400);
    }

    const filters = parsed.data;
    const { reviews, meta, properties } = await queryFilteredReviews(filters);
    const propertyIds = properties.map((p) => p.id);

    // Comparison is always cross-property. Keep date/sentiment/etc. filters, but
    // never collapse the table to a single propertyId selection.
    const comparisonReviews =
      filters.propertyId === 'all'
        ? reviews
        : (await queryFilteredReviews({ ...filters, propertyId: 'all' })).reviews;

    // Week-over-week uses calendar ISO weeks ending "now". Ignore the date filter so
    // historical ranges do not blank the required current/previous week KPIs.
    const weekReviews =
      !filters.dateFrom && !filters.dateTo
        ? reviews
        : (await queryFilteredReviews({ ...filters, dateFrom: '', dateTo: '' })).reviews;

    const aspects = aspectStats(reviews);
    const comparison = propertyComparison(comparisonReviews, propertyIds, properties);

    return Response.json({
      meta,
      filters,
      properties,
      kpis: {
        totalReviews: reviews.length,
        avgRating: averageRating(reviews),
        sentiment: sentimentCounts(reviews),
        sentimentPct: sentimentPercentages(reviews),
        analysedCount: reviews.filter((r) => r.analysis).length,
        weekOverWeek: weekOverWeekRating(weekReviews),
      },
      trends: {
        rating: timeseriesRating(reviews),
        sentiment: timeseriesSentiment(reviews),
      },
      ratingDistribution: ratingDistribution(reviews),
      aspects,
      aspectViews: buildAspectViews(aspects),
      comparison,
      comparisonCharts: buildComparisonCharts(comparison),
    });
  } catch (e: unknown) {
    return handleRouteError(e, 'Analytics failed');
  }
}

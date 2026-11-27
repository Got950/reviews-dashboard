import { describe, expect, it } from 'vitest';
import {
  applyFilters,
  averageRating,
  buildAspectViews,
  buildComparisonCharts,
  defaultFilters,
  negativeAspectShare,
  pickAspectStrengthWeakness,
  propertyComparison,
  sentimentCounts,
  sentimentPercentages,
  weekOverWeekRating,
  type AspectStats,
} from './compute';
import type { EnrichedReview } from '@/lib/types/reviews';

function review(partial: Partial<EnrichedReview> & { id: string; propertyId: string }): EnrichedReview {
  return {
    source: 'Booking.com',
    sourceReviewId: null,
    sourceUrl: null,
    reviewDate: '2024-08-01',
    submittedAt: '2024-08-01T12:00:00.000Z',
    text: 'Sample',
    positiveText: null,
    negativeText: null,
    language: 'en',
    rating: 8,
    ratingScaleMax: 10,
    reviewerName: 'Guest',
    ingestedAt: '2024-08-01T12:00:00.000Z',
    isDemo: true,
    analysis: {
      reviewId: partial.id,
      sentiment: 'positive',
      sentimentScore: 2,
      confidence: 0.8,
      aspects: [],
      method: 'test',
      version: '1',
      analyzedAt: '2024-08-01T12:00:00.000Z',
    },
    ...partial,
  };
}

describe('analytics compute', () => {
  it('computes review-weighted average and ignores missing ratings', () => {
    const reviews = [
      review({ id: '1', propertyId: 'azzurro-potts-point', rating: 8 }),
      review({ id: '2', propertyId: 'azzurro-potts-point', rating: 10 }),
      review({ id: '3', propertyId: 'azzurro-potts-point', rating: null }),
    ];
    expect(averageRating(reviews)).toBe(9);
  });

  it('returns null average for empty set', () => {
    expect(averageRating([])).toBeNull();
  });

  it('computes current vs previous ISO-week average rating', () => {
    // Wednesday 2024-08-14 UTC → current week Mon 2024-08-12 … Sun 2024-08-18
    const now = new Date('2024-08-14T12:00:00.000Z');
    const reviews = [
      review({
        id: 'cur-1',
        propertyId: 'azzurro-potts-point',
        rating: 8,
        submittedAt: '2024-08-13T10:00:00.000Z',
      }),
      review({
        id: 'cur-2',
        propertyId: 'azzurro-potts-point',
        rating: 10,
        submittedAt: '2024-08-14T10:00:00.000Z',
      }),
      review({
        id: 'prev-1',
        propertyId: 'azzurro-potts-point',
        rating: 6,
        submittedAt: '2024-08-06T10:00:00.000Z',
      }),
      review({
        id: 'prev-2',
        propertyId: 'azzurro-potts-point',
        rating: 8,
        submittedAt: '2024-08-07T10:00:00.000Z',
      }),
      // Outside both windows
      review({
        id: 'old',
        propertyId: 'azzurro-potts-point',
        rating: 2,
        submittedAt: '2024-07-01T10:00:00.000Z',
      }),
    ];

    const wow = weekOverWeekRating(reviews, now);
    expect(wow.current).toMatchObject({
      weekStart: '2024-08-12',
      weekEnd: '2024-08-18',
      avgRating: 9,
      count: 2,
    });
    expect(wow.previous).toMatchObject({
      weekStart: '2024-08-05',
      weekEnd: '2024-08-11',
      avgRating: 7,
      count: 2,
    });
    expect(wow.delta).toBe(2);
    expect(wow.deltaPct).toBeCloseTo(28.6, 1);
  });

  it('reports share of negative reviews mentioning an aspect', () => {
    const reviews = [
      review({
        id: '1',
        propertyId: 'azzurro-potts-point',
        analysis: {
          reviewId: '1',
          sentiment: 'negative',
          sentimentScore: -2,
          confidence: 1,
          aspects: [
            {
              aspect: 'cleanliness',
              sentiment: 'negative',
              confidence: 0.7,
              snippet: 'dirty room',
            },
          ],
          method: 't',
          version: '1',
          analyzedAt: '',
        },
      }),
      review({
        id: '2',
        propertyId: 'azzurro-potts-point',
        analysis: {
          reviewId: '2',
          sentiment: 'negative',
          sentimentScore: -1,
          confidence: 1,
          aspects: [
            {
              aspect: 'noise',
              sentiment: 'negative',
              confidence: 0.7,
              snippet: 'too noisy',
            },
          ],
          method: 't',
          version: '1',
          analyzedAt: '',
        },
      }),
      review({
        id: '3',
        propertyId: 'azzurro-potts-point',
        analysis: {
          reviewId: '3',
          sentiment: 'positive',
          sentimentScore: 2,
          confidence: 1,
          aspects: [
            {
              aspect: 'cleanliness',
              sentiment: 'positive',
              confidence: 0.7,
              snippet: 'spotless',
            },
          ],
          method: 't',
          version: '1',
          analyzedAt: '',
        },
      }),
    ];

    const share = negativeAspectShare(reviews, 'cleanliness');
    expect(share.negativeCount).toBe(2);
    expect(share.mentionCount).toBe(1);
    expect(share.pct).toBe(50);
  });

  it('sentiment percentages use analysed denominator', () => {
    const reviews = [
      review({ id: '1', propertyId: 'azzurro-potts-point', analysis: { reviewId: '1', sentiment: 'positive', sentimentScore: 1, confidence: 1, aspects: [], method: 't', version: '1', analyzedAt: '' } }),
      review({ id: '2', propertyId: 'azzurro-potts-point', analysis: { reviewId: '2', sentiment: 'negative', sentimentScore: -1, confidence: 1, aspects: [], method: 't', version: '1', analyzedAt: '' } }),
      review({ id: '3', propertyId: 'azzurro-potts-point', analysis: null }),
    ];
    expect(sentimentCounts(reviews)).toEqual({ positive: 1, neutral: 0, negative: 1 });
    expect(sentimentPercentages(reviews)).toEqual({ positive: 50, neutral: 0, negative: 50 });
  });

  it('filters combine property, sentiment, and search', () => {
    const reviews = [
      review({
        id: '1',
        propertyId: 'azzurro-potts-point',
        text: 'Clean room near harbour',
        analysis: { reviewId: '1', sentiment: 'positive', sentimentScore: 1, confidence: 1, aspects: [], method: 't', version: '1', analyzedAt: '' },
      }),
      review({
        id: '2',
        propertyId: 'azzurro-central-sydney',
        text: 'Dirty bathroom',
        analysis: { reviewId: '2', sentiment: 'negative', sentimentScore: -1, confidence: 1, aspects: [], method: 't', version: '1', analyzedAt: '' },
      }),
    ];
    const filters = {
      ...defaultFilters(),
      propertyId: 'azzurro-potts-point',
      sentiment: 'positive' as const,
      search: 'harbour',
    };
    expect(applyFilters(reviews, filters)).toHaveLength(1);
  });

  it('marks insufficient data for low-volume properties', () => {
    const reviews = [
      review({ id: '1', propertyId: 'azzurro-potts-point' }),
      review({ id: '2', propertyId: 'azzurro-potts-point' }),
    ];
    const rows = propertyComparison(reviews, ['azzurro-potts-point', 'azzurro-central-sydney']);
    expect(rows[0].insufficientData).toBe(true);
    expect(rows[1].reviewCount).toBe(0);
  });

  it('does not reuse the same aspect for strength and weakness when another exists', () => {
    const aspects: AspectStats[] = [
      {
        aspect: 'room_comfort',
        label: 'Room comfort',
        mentionCount: 20,
        positive: 12,
        neutral: 2,
        negative: 6,
        examples: [],
        byMonth: {},
      },
      {
        aspect: 'wifi',
        label: 'Wi‑Fi',
        mentionCount: 8,
        positive: 1,
        neutral: 0,
        negative: 7,
        examples: [],
        byMonth: {},
      },
    ];
    const picked = pickAspectStrengthWeakness(aspects);
    expect(picked.topPositiveAspect).toBe('Room comfort');
    expect(picked.topNegativeAspect).toBe('Wi‑Fi');
    expect(picked.strength?.aspect).toBe('room_comfort');
    expect(picked.weakness?.aspect).toBe('wifi');
  });

  it('builds ranked aspect and comparison view models on the server', () => {
    const aspects: AspectStats[] = [
      {
        aspect: 'room_comfort',
        label: 'Room comfort',
        mentionCount: 20,
        positive: 12,
        neutral: 2,
        negative: 6,
        examples: [],
        byMonth: {},
      },
      {
        aspect: 'wifi',
        label: 'Wi‑Fi',
        mentionCount: 8,
        positive: 1,
        neutral: 0,
        negative: 7,
        examples: [],
        byMonth: {},
      },
    ];
    const views = buildAspectViews(aspects, { chartLimit: 1, listLimit: 1, evidenceLimit: 1 });
    expect(views.chart).toEqual([
      { name: 'Room comfort', positive: 12, neutral: 2, negative: 6 },
    ]);
    expect(views.mostPositive[0]?.label).toBe('Room comfort');
    expect(views.mostNegative[0]?.label).toBe('Wi‑Fi');
    expect(views.evidence).toHaveLength(1);

    const charts = buildComparisonCharts([
      {
        propertyId: 'azzurro-central-sydney',
        name: 'Azzurro Central Sydney',
        shortName: 'Central Sydney',
        color: '#000',
        reviewCount: 10,
        avgRating: 8.2,
        sentiment: { positive: 1, neutral: 0, negative: 0 },
        sentimentPct: { positive: 100, neutral: 0, negative: 0 },
        topPositiveAspect: 'Room comfort',
        topNegativeAspect: 'Noise',
        insufficientData: false,
      },
    ]);
    expect(charts.volume).toEqual([
      { name: 'Central Sydney', reviews: 10, avg: 8.2 },
    ]);
  });
});

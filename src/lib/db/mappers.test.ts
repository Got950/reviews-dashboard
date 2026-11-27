import { describe, expect, it } from 'vitest';
import { enrichReviews, mapReviewRow, type AspectRow, type ReviewRow, type SentimentRow } from './mappers';

const baseRow: ReviewRow = {
  id: 'r1',
  property_id: 'azzurro-potts-point',
  source: 'Booking.com',
  source_review_id: 'src-1',
  source_url: null,
  review_date: '2024-05-01',
  submitted_at: '2024-05-01T10:00:00.000Z',
  text: 'Clean and quiet',
  positive_text: 'Clean',
  negative_text: null,
  language: 'en',
  rating: '9.0',
  rating_scale_max: '10',
  reviewer_name: 'Alex',
  ingested_at: '2024-05-02T00:00:00.000Z',
  is_demo: true,
  raw: null,
};

describe('db mappers', () => {
  it('maps review rows to domain records', () => {
    const mapped = mapReviewRow(baseRow);
    expect(mapped.propertyId).toBe('azzurro-potts-point');
    expect(mapped.rating).toBe(9);
    expect(mapped.isDemo).toBe(true);
    expect(mapped.positiveText).toBe('Clean');
  });

  it('enriches reviews with sentiment and aspects', () => {
    const sentiments: SentimentRow[] = [
      {
        review_id: 'r1',
        sentiment: 'positive',
        sentiment_score: '2',
        confidence: '0.9',
        method: 'test',
        version: '1.0.0',
        analyzed_at: '2024-05-02T00:00:00.000Z',
      },
    ];
    const aspects: AspectRow[] = [
      {
        review_id: 'r1',
        aspect: 'cleanliness',
        sentiment: 'positive',
        confidence: '0.8',
        snippet: 'Clean',
      },
    ];
    const enriched = enrichReviews([baseRow], sentiments, aspects);
    expect(enriched[0].analysis?.sentiment).toBe('positive');
    expect(enriched[0].analysis?.aspects).toHaveLength(1);
  });
});

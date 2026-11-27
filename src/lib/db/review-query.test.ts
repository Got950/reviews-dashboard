import { describe, expect, it } from 'vitest';
import { defaultFilters } from '@/lib/analytics/compute';
import { buildReviewWhere } from './review-query';

describe('buildReviewWhere', () => {
  it('builds empty where for default filters', () => {
    const built = buildReviewWhere(defaultFilters());
    expect(built.whereSql).toBe('');
    expect(built.params).toEqual([]);
  });

  it('applies strict demo / live is_demo separation', () => {
    const demo = buildReviewWhere(defaultFilters(), { isDemo: true });
    expect(demo.whereSql).toBe('WHERE r.is_demo = true');

    const live = buildReviewWhere(defaultFilters(), { isDemo: false });
    expect(live.whereSql).toBe('WHERE r.is_demo = false');
  });

  it('combines property, sentiment, rating, aspect, and search', () => {
    const built = buildReviewWhere({
      ...defaultFilters(),
      propertyId: 'azzurro-potts-point',
      sentiment: 'negative',
      minRating: 3,
      maxRating: 7,
      aspect: 'wifi',
      search: 'slow',
    });
    expect(built.whereSql).toContain('property_id');
    expect(built.whereSql).toContain('sentiment_analyses');
    expect(built.whereSql).toContain('aspect_analyses');
    expect(built.whereSql).toContain('ILIKE');
    expect(built.params).toContain('azzurro-potts-point');
    expect(built.params).toContain('negative');
    expect(built.params).toContain('wifi');
    expect(built.params).toContain('%slow%');
  });
});

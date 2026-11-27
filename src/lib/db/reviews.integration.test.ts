import { afterAll, describe, expect, it } from 'vitest';
import { closePool, isDatabaseConfigured } from '@/lib/db/pool';
import { countAllReviews, computeStoreMeta } from '@/lib/db/reviews';
import { listActiveProperties } from '@/lib/db/properties';
import { buildReviewWhere, countMatchingReviews, listPaginatedEnrichedReviews } from '@/lib/db/review-query';
import { defaultFilters } from '@/lib/analytics/compute';

const run = isDatabaseConfigured();

describe.runIf(run)('PostgreSQL integration', () => {
  afterAll(async () => {
    await closePool();
  });

  it('reads active properties from PostgreSQL', async () => {
    const properties = await listActiveProperties();
    expect(properties.length).toBeGreaterThanOrEqual(4);
    expect(properties.every((p) => p.id.startsWith('azzurro-') || p.id.includes('olympic'))).toBe(true);
  });

  it('counts reviews and store meta', async () => {
    const total = await countAllReviews();
    expect(total).toBeGreaterThan(0);
    const meta = await computeStoreMeta();
    expect(meta.sourceLabel).toBeTruthy();
  });

  it('paginates and filters without loading the full corpus as one page', async () => {
    const page = await listPaginatedEnrichedReviews({
      filters: defaultFilters(),
      page: 1,
      pageSize: 10,
      sort: 'date',
      dir: 'desc',
    });
    expect(page.reviews.length).toBeLessThanOrEqual(10);
    expect(page.total).toBeGreaterThanOrEqual(page.reviews.length);
    expect(page.totalPages).toBeGreaterThanOrEqual(1);

    const filteredCount = await countMatchingReviews({
      ...defaultFilters(),
      propertyId: 'azzurro-potts-point',
    });
    expect(filteredCount).toBeGreaterThanOrEqual(0);
    expect(buildReviewWhere({ ...defaultFilters(), propertyId: 'azzurro-potts-point' }).params).toContain(
      'azzurro-potts-point'
    );
  });
});

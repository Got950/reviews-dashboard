import demoBundle from '@/data/demo-booking-reviews.json';
import {
  activateLiveDataSource,
  getDataSourceState,
  type PropertyDataCoverage,
  type StoreMeta,
} from '@/lib/data/data-source';
import {
  activeIsDemoFilter,
  computeStoreMeta,
  countAllReviews,
  importReviewRecords,
  listEnrichedReviews,
  reanalyzeAllReviews,
  replaceWithDemoReviews,
} from '@/lib/db/reviews';
import {
  getEnrichedReviewById,
  listFilteredEnrichedReviews,
  listPaginatedEnrichedReviews,
} from '@/lib/db/review-query';
import { listActiveProperties } from '@/lib/db/properties';
import type { DashboardFilters, ImportReport, ReviewRecord, SortDir, SortKey } from '@/lib/types/reviews';

function demoReviews(): ReviewRecord[] {
  return (demoBundle.reviews as ReviewRecord[]).map((r) => ({
    ...r,
    source: 'Booking.com' as const,
    isDemo: true,
  }));
}

/**
 * Ensure demo fixture is loaded when the reviews table is empty.
 * Never reseeds synthetic data while LIVE mode is active — that would
 * silently replace preserved genuine reviews after a connection failure.
 */
export async function ensureSeeded(): Promise<void> {
  const state = await getDataSourceState();
  if (state.mode === 'live') return;

  const total = await countAllReviews();
  if (total === 0) {
    await replaceWithDemoReviews(demoReviews());
  }
}

/** Full enriched corpus — prefer filtered/paginated helpers for API reads. */
export async function getEnrichedReviews() {
  await ensureSeeded();
  return listEnrichedReviews();
}

export async function getStoreBootstrap() {
  await ensureSeeded();
  const [meta, properties] = await Promise.all([computeStoreMeta(), listActiveProperties()]);
  return { meta, properties };
}

export async function queryReviewsPage(opts: {
  filters: DashboardFilters;
  page: number;
  pageSize: number;
  sort: SortKey;
  dir: SortDir;
}) {
  await ensureSeeded();
  const isDemo = await activeIsDemoFilter();
  const [page, properties, meta] = await Promise.all([
    listPaginatedEnrichedReviews({ ...opts, isDemo }),
    listActiveProperties(),
    computeStoreMeta(),
  ]);
  return { ...page, properties, meta };
}

export async function queryFilteredReviews(filters: DashboardFilters) {
  await ensureSeeded();
  const isDemo = await activeIsDemoFilter();
  const [reviews, properties, meta] = await Promise.all([
    listFilteredEnrichedReviews(filters, { isDemo }),
    listActiveProperties(),
    computeStoreMeta(),
  ]);
  return { reviews, properties, meta };
}

export async function getReviewById(id: string) {
  await ensureSeeded();
  const review = await getEnrichedReviewById(id);
  if (!review) return null;

  const isDemo = await activeIsDemoFilter();
  if (isDemo === true && !review.isDemo) return null;
  if (isDemo === false && review.isDemo) return null;
  return review;
}

export async function resetToDemo(): Promise<{
  meta: StoreMeta;
  reviewCount: number;
}> {
  return replaceWithDemoReviews(demoReviews());
}

export async function importReviews(
  incoming: ReviewRecord[],
  opts?: { replaceDemo?: boolean; replacePropertyIds?: string[] }
): Promise<{ report: ImportReport; meta: StoreMeta }> {
  await ensureSeeded();
  const result = await importReviewRecords(incoming, opts);

  // Authorised file import of genuine reviews activates LIVE mode.
  const genuine = incoming.filter((r) => !r.isDemo);
  if (genuine.length > 0 && result.report.imported > 0) {
    const properties = await listActiveProperties();
    const byProperty = new Map<string, number>();
    for (const r of genuine) {
      byProperty.set(r.propertyId, (byProperty.get(r.propertyId) ?? 0) + 1);
    }
    const coverage: PropertyDataCoverage[] = properties.map((p) => ({
      propertyId: p.id,
      propertyName: p.name,
      hasGenuineReviews: (byProperty.get(p.id) ?? 0) > 0,
      hasOfficialScores: false,
      lastSyncStatus: byProperty.has(p.id) ? 'success' : null,
      lastSyncAt: byProperty.has(p.id) ? new Date().toISOString() : null,
      lastSyncError: null,
    }));
    if (coverage.some((c) => c.hasGenuineReviews)) {
      await activateLiveDataSource({ coverage });
    }
  }

  const meta = await computeStoreMeta();
  return { report: result.report, meta };
}

export async function reanalyzeAll(): Promise<number> {
  await ensureSeeded();
  return reanalyzeAllReviews();
}

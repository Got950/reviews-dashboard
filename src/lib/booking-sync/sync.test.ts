import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/booking-sync', () => ({
  listSyncProperties: vi.fn(),
  getSyncCursor: vi.fn(async () => ({ fromDate: null, nextPageUrl: null })),
  saveSyncCursor: vi.fn(async () => undefined),
  markPropertySyncResult: vi.fn(async () => undefined),
  beginSyncRun: vi.fn(async () => 1),
  finishSyncRun: vi.fn(async () => undefined),
  withSyncLock: vi.fn(async (fn: () => Promise<unknown>) => ({
    acquired: true,
    result: await fn(),
  })),
}));

vi.mock('@/lib/db/reviews', () => ({
  computeStoreMeta: vi.fn(async () => ({
    isDemo: true,
    mode: 'demo',
    sourceLabel: 'DEMO — manually scraped',
    connectionStatus: 'none',
    connectionLabel: 'DEMO — manually scraped',
    partial: false,
    coverage: [],
    lastError: null,
    updatedAt: new Date().toISOString(),
  })),
  upsertSyncedReviews: vi.fn(async () => ({
    report: {
      imported: 1,
      updated: 0,
      duplicates: 0,
      skipped: 0,
      failed: 0,
      errors: [],
    },
    meta: {
      isDemo: false,
      mode: 'live',
      sourceLabel: 'LIVE DATA',
      connectionStatus: 'connected',
      connectionLabel: 'LIVE DATA',
      partial: false,
      coverage: [],
      lastError: null,
      updatedAt: new Date().toISOString(),
    },
    changed: true,
  })),
}));

vi.mock('@/lib/db/insights', () => ({
  clearAiInsights: vi.fn(async () => undefined),
}));

vi.mock('@/lib/db/booking-scores', () => ({
  savePropertyScoreSnapshot: vi.fn(async () => ({ inserted: true, snapshot: null })),
  markPropertyScoreSync: vi.fn(async () => undefined),
}));

vi.mock('@/lib/db/pool', () => ({
  query: vi.fn(async (sql: string) => {
    if (sql.includes('is_demo = false')) {
      return {
        rows: [
          { property_id: 'azzurro-potts-point', n: '1' },
          { property_id: 'azzurro-darling-harbour', n: '1' },
        ],
      };
    }
    if (sql.includes('booking_property_scores')) {
      return {
        rows: [
          { property_id: 'azzurro-potts-point' },
          { property_id: 'azzurro-darling-harbour' },
        ],
      };
    }
    return { rows: [] };
  }),
}));

vi.mock('@/lib/data/data-source', () => ({
  getDataSourceState: vi.fn(async () => ({
    mode: 'demo',
    connectionStatus: 'none',
    activatedAt: null,
    lastValidatedAt: null,
    lastError: null,
    coverage: [],
    partial: false,
  })),
  activateLiveDataSource: vi.fn(async () => ({
    mode: 'live',
    connectionStatus: 'partial',
    activatedAt: new Date().toISOString(),
    lastValidatedAt: new Date().toISOString(),
    lastError: null,
    coverage: [],
    partial: true,
  })),
  markLiveConnectionIssue: vi.fn(async (input: { status: string }) => ({
    mode: 'live',
    connectionStatus: input.status,
    activatedAt: new Date().toISOString(),
    lastValidatedAt: null,
    lastError: 'err',
    coverage: [],
    partial: true,
  })),
}));

vi.mock('@/lib/booking-sync/provider', () => ({
  createBookingProvider: vi.fn(),
}));

import { activateLiveDataSource, markLiveConnectionIssue } from '@/lib/data/data-source';
import { createBookingProvider } from '@/lib/booking-sync/provider';
import { runBookingSync } from '@/lib/booking-sync/sync';
import * as bookingDb from '@/lib/db/booking-sync';
import * as reviewDb from '@/lib/db/reviews';
import { clearAiInsights } from '@/lib/db/insights';

describe('booking sync orchestration', () => {
  const envKeys = [
    'BOOKING_SYNC_ENABLED',
    'BOOKING_PROVIDER',
    'BOOKING_API_KEY',
    'BOOKING_CLIENT_ID',
    'BOOKING_CLIENT_SECRET',
  ] as const;
  const prev: Partial<Record<(typeof envKeys)[number], string | undefined>> = {};

  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of envKeys) prev[key] = process.env[key];
    process.env.BOOKING_SYNC_ENABLED = 'true';
    process.env.BOOKING_PROVIDER = 'connectivity';
    process.env.BOOKING_API_KEY = 'test-jwt';

    vi.mocked(bookingDb.listSyncProperties).mockResolvedValue([
      {
        id: 'azzurro-potts-point',
        name: 'Azzurro Potts Point',
        active: true,
        bookingPropertyId: '111',
        bookingUrl: null,
        lastSyncAt: null,
        lastSyncStatus: null,
        lastSyncError: null,
      },
      {
        id: 'azzurro-central-sydney',
        name: 'Azzurro Central Sydney',
        active: true,
        bookingPropertyId: null,
        bookingUrl: null,
        lastSyncAt: null,
        lastSyncStatus: null,
        lastSyncError: null,
      },
      {
        id: 'azzurro-darling-harbour',
        name: 'Azzurro Darling Harbour',
        active: true,
        bookingPropertyId: '333',
        bookingUrl: null,
        lastSyncAt: null,
        lastSyncStatus: null,
        lastSyncError: null,
      },
      {
        id: 'azzurro-olympic-paddington',
        name: 'Olympic Hotel Paddington',
        active: false,
        bookingPropertyId: '444',
        bookingUrl: null,
        lastSyncAt: null,
        lastSyncStatus: null,
        lastSyncError: null,
      },
    ]);

    vi.mocked(createBookingProvider).mockReturnValue({
      name: 'connectivity',
      isLiveEnabled: () => true,
      verifyCredentials: vi.fn(async () => undefined),
      fetchReviewsPage: vi.fn(async ({ bookingPropertyId }) => ({
        reviews: [
          {
            sourceReviewId: `rev-${bookingPropertyId}`,
            bookingPropertyId,
            reviewerName: 'Alex',
            createdAt: '2024-01-02 10:00:00',
            lastChangedAt: null,
            rating: 8,
            ratingScaleMax: 10,
            positiveText: 'Clean rooms',
            negativeText: null,
            headline: null,
            language: 'en',
            sourceUrl: null,
            propertyReplyText: null,
            propertyReplyUpdatedAt: null,
            raw: {},
          },
        ],
        nextPageUrl: null,
      })),
      fetchPropertyScores: vi.fn(async (bookingPropertyId: string) => ({
        bookingPropertyId,
        reviewScore: 8.5,
        reviewCount: 10,
        categories: {
          review_score: { score: 8.5, reviewCount: 10 },
        },
        raw: {},
      })),
      postReviewReply: vi.fn(async () => ({
        ok: true,
        ruid: 'ruid',
        errors: [],
        warnings: [],
      })),
    });
  });

  afterEach(() => {
    for (const key of envKeys) {
      if (prev[key] === undefined) delete process.env[key];
      else process.env[key] = prev[key];
    }
  });

  it('never fetches outside the four configured properties and skips missing IDs', async () => {
    const result = await runBookingSync('manual');
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.summary.propertiesTargeted).toBe(4);
    const byId = Object.fromEntries(
      result.summary.propertyResults.map((r) => [r.propertyId, r])
    );
    expect(byId['azzurro-central-sydney']?.status).toBe('skipped');
    expect(byId['azzurro-olympic-paddington']?.status).toBe('skipped');
    expect(byId['azzurro-potts-point']?.status).toBe('success');
    expect(byId['azzurro-darling-harbour']?.status).toBe('success');

    const provider = vi.mocked(createBookingProvider).mock.results[0]!.value;
    expect(provider.verifyCredentials).toHaveBeenCalled();
    expect(provider.fetchReviewsPage).toHaveBeenCalledTimes(2);
    expect(clearAiInsights).toHaveBeenCalled();
    expect(activateLiveDataSource).toHaveBeenCalled();
  });

  it('skips when sync is disabled', async () => {
    process.env.BOOKING_SYNC_ENABLED = 'false';
    const result = await runBookingSync('scheduled');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary.status).toBe('skipped');
    expect(reviewDb.upsertSyncedReviews).not.toHaveBeenCalled();
  });

  it('reports lock contention without starting a second job', async () => {
    vi.mocked(bookingDb.withSyncLock).mockResolvedValueOnce({ acquired: false });
    const result = await runBookingSync('manual');
    expect(result.ok).toBe(false);
    expect(result.locked).toBe(false);
  });

  it('records failed property synchronisation', async () => {
    vi.mocked(createBookingProvider).mockReturnValue({
      name: 'connectivity',
      isLiveEnabled: () => true,
      verifyCredentials: vi.fn(async () => undefined),
      fetchReviewsPage: vi.fn(async () => {
        throw new Error('upstream unavailable');
      }),
      fetchPropertyScores: vi.fn(async () => {
        throw new Error('score unavailable');
      }),
      postReviewReply: vi.fn(async () => ({
        ok: false,
        ruid: null,
        errors: ['rejected'],
        warnings: [],
      })),
    });

    const result = await runBookingSync('manual');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary.status).toBe('failed');
    expect(result.summary.errorMessage).toContain('upstream unavailable');
  });

  it('preserves LIVE mode and marks connection_error when all properties fail', async () => {
    const { getDataSourceState } = await import('@/lib/data/data-source');
    vi.mocked(getDataSourceState).mockResolvedValue({
      mode: 'live',
      connectionStatus: 'connected',
      activatedAt: new Date().toISOString(),
      lastValidatedAt: new Date().toISOString(),
      lastError: null,
      coverage: [],
      partial: false,
    });

    vi.mocked(createBookingProvider).mockReturnValue({
      name: 'connectivity',
      isLiveEnabled: () => true,
      verifyCredentials: vi.fn(async () => undefined),
      fetchReviewsPage: vi.fn(async () => {
        throw new Error('upstream unavailable');
      }),
      fetchPropertyScores: vi.fn(async () => {
        throw new Error('score unavailable');
      }),
      postReviewReply: vi.fn(async () => ({
        ok: false,
        ruid: null,
        errors: [],
        warnings: [],
      })),
    });

    const result = await runBookingSync('manual');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary.status).toBe('failed');
    expect(markLiveConnectionIssue).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'connection_error' })
    );
    expect(activateLiveDataSource).not.toHaveBeenCalled();
  });
});

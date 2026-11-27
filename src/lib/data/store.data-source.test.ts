import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = {
  mode: 'demo' as 'demo' | 'live',
  reviewCount: 0,
  replacedDemo: 0,
};

vi.mock('@/lib/data/data-source', () => ({
  getDataSourceState: vi.fn(async () => ({
    mode: state.mode,
    connectionStatus: state.mode === 'live' ? 'connected' : 'none',
    activatedAt: state.mode === 'live' ? '2024-01-01T00:00:00.000Z' : null,
    lastValidatedAt: null,
    lastError: null,
    coverage: [],
    partial: false,
  })),
  activateLiveDataSource: vi.fn(async () => {
    state.mode = 'live';
    return {
      mode: 'live',
      connectionStatus: 'connected',
      activatedAt: '2024-01-01T00:00:00.000Z',
      lastValidatedAt: '2024-01-01T00:00:00.000Z',
      lastError: null,
      coverage: [],
      partial: false,
    };
  }),
  setDemoDataSource: vi.fn(async () => {
    state.mode = 'demo';
    return {
      mode: 'demo',
      connectionStatus: 'none',
      activatedAt: null,
      lastValidatedAt: null,
      lastError: null,
      coverage: [],
      partial: false,
    };
  }),
}));

vi.mock('@/lib/db/reviews', () => ({
  countAllReviews: vi.fn(async () => state.reviewCount),
  replaceWithDemoReviews: vi.fn(async () => {
    state.replacedDemo += 1;
    state.reviewCount = 48;
    state.mode = 'demo';
    return {
      meta: {
        isDemo: true,
        mode: 'demo',
        sourceLabel: 'DEMO — manually scraped',
        connectionStatus: 'none',
        connectionLabel: 'DEMO — manually scraped',
        partial: false,
        coverage: [],
        lastError: null,
        updatedAt: new Date().toISOString(),
      },
      reviewCount: 48,
    };
  }),
  computeStoreMeta: vi.fn(async () => ({
    isDemo: state.mode === 'demo',
    mode: state.mode,
    sourceLabel: state.mode === 'demo' ? 'DEMO — manually scraped' : 'LIVE DATA',
    connectionStatus: state.mode === 'demo' ? 'none' : 'connected',
    connectionLabel: state.mode === 'demo' ? 'DEMO — manually scraped' : 'LIVE DATA',
    partial: false,
    coverage: [],
    lastError: null,
    updatedAt: new Date().toISOString(),
  })),
  activeIsDemoFilter: vi.fn(async () => state.mode === 'demo'),
  importReviewRecords: vi.fn(),
  listEnrichedReviews: vi.fn(),
  reanalyzeAllReviews: vi.fn(),
}));

vi.mock('@/lib/db/review-query', () => ({
  getEnrichedReviewById: vi.fn(),
  listFilteredEnrichedReviews: vi.fn(async () => []),
  listPaginatedEnrichedReviews: vi.fn(async () => ({
    reviews: [],
    total: 0,
    page: 1,
    pageSize: 10,
    totalPages: 1,
  })),
}));

vi.mock('@/lib/db/properties', () => ({
  listActiveProperties: vi.fn(async () => [
    { id: 'azzurro-potts-point', name: 'Azzurro Potts Point' },
  ]),
}));

import { ensureSeeded } from '@/lib/data/store';
import { replaceWithDemoReviews } from '@/lib/db/reviews';

describe('ensureSeeded respects persisted data-source mode', () => {
  beforeEach(() => {
    state.mode = 'demo';
    state.reviewCount = 0;
    state.replacedDemo = 0;
    vi.clearAllMocks();
  });

  it('seeds DEMO corpus when empty and mode is demo', async () => {
    await ensureSeeded();
    expect(replaceWithDemoReviews).toHaveBeenCalled();
    expect(state.replacedDemo).toBe(1);
  });

  it('8. never reseeds synthetic data when LIVE (even if reviews empty after outage)', async () => {
    state.mode = 'live';
    state.reviewCount = 0;
    await ensureSeeded();
    expect(replaceWithDemoReviews).not.toHaveBeenCalled();
    expect(state.replacedDemo).toBe(0);
  });
});

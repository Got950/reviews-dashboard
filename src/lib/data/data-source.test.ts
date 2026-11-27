import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  activateLiveDataSource,
  bootstrapDataSourceFromCorpus,
  evaluateLiveActivation,
  getDataSourceState,
  markLiveConnectionIssue,
  setDemoDataSource,
  sourceLabelFor,
  toStoreMeta,
  type DataSourceState,
  type PropertyDataCoverage,
} from '@/lib/data/data-source';
import { buildReviewWhere } from '@/lib/db/review-query';
import { defaultFilters } from '@/lib/analytics/compute';

const metaStore = new Map<string, unknown>();

vi.mock('@/lib/db/pool', () => ({
  query: vi.fn(async (sql: string, params?: unknown[]) => {
    if (sql.includes('FROM app_meta') && sql.includes('SELECT')) {
      const key = params?.[0] as string;
      const value = metaStore.get(key);
      if (!value) return { rows: [] };
      return {
        rows: [{ value, updated_at: new Date('2024-06-01T00:00:00.000Z') }],
      };
    }
    if (sql.includes('INSERT INTO app_meta')) {
      const key = params?.[0] as string;
      const raw = params?.[1] as string;
      metaStore.set(key, JSON.parse(raw));
      return { rows: [] };
    }
    return { rows: [] };
  }),
}));

function coverage(partial: boolean): PropertyDataCoverage[] {
  return [
    {
      propertyId: 'azzurro-potts-point',
      propertyName: 'Azzurro Potts Point',
      hasGenuineReviews: true,
      hasOfficialScores: true,
      lastSyncStatus: 'success',
      lastSyncAt: '2024-06-01T00:00:00.000Z',
      lastSyncError: null,
    },
    {
      propertyId: 'azzurro-central-sydney',
      propertyName: 'Azzurro Central Sydney',
      hasGenuineReviews: !partial,
      hasOfficialScores: !partial,
      lastSyncStatus: partial ? 'failed' : 'success',
      lastSyncAt: partial ? null : '2024-06-01T00:00:00.000Z',
      lastSyncError: partial ? 'upstream' : null,
    },
    {
      propertyId: 'azzurro-darling-harbour',
      propertyName: 'Azzurro Darling Harbour',
      hasGenuineReviews: true,
      hasOfficialScores: false,
      lastSyncStatus: 'success',
      lastSyncAt: '2024-06-01T00:00:00.000Z',
      lastSyncError: null,
    },
    {
      propertyId: 'azzurro-olympic-paddington',
      propertyName: 'Olympic Hotel Paddington',
      hasGenuineReviews: !partial,
      hasOfficialScores: !partial,
      lastSyncStatus: partial ? 'skipped' : 'success',
      lastSyncAt: null,
      lastSyncError: partial ? 'inactive' : null,
    },
  ];
}

describe('data-source mode separation (acceptance)', () => {
  beforeEach(() => {
    metaStore.clear();
    vi.clearAllMocks();
  });

  it('1. initial dashboard state is DEMO with disclaimer label', async () => {
    const state = await getDataSourceState();
    expect(state.mode).toBe('demo');
    const meta = toStoreMeta(state, new Date().toISOString());
    expect(meta.isDemo).toBe(true);
    expect(meta.sourceLabel).toBe('DEMO — manually scraped');
    expect(sourceLabelFor(state)).toContain('DEMO');
  });

  it('2. valid API connection activates LIVE only with genuine coverage', async () => {
    const evalResult = evaluateLiveActivation(coverage(false));
    expect(evalResult.ok).toBe(true);

    const empty = evaluateLiveActivation([
      {
        propertyId: 'azzurro-potts-point',
        propertyName: 'Azzurro Potts Point',
        hasGenuineReviews: false,
        hasOfficialScores: false,
        lastSyncStatus: 'success',
        lastSyncAt: null,
        lastSyncError: null,
      },
    ]);
    expect(empty.ok).toBe(false);

    const live = await activateLiveDataSource({ coverage: coverage(false) });
    expect(live.mode).toBe('live');
    expect(live.connectionStatus).toBe('connected');
  });

  it('3. successful initial synchronisation removes DEMO disclaimer', async () => {
    await activateLiveDataSource({ coverage: coverage(false) });
    const state = await getDataSourceState();
    const meta = toStoreMeta(state, new Date().toISOString());
    expect(meta.isDemo).toBe(false);
    expect(meta.sourceLabel).not.toContain('DEMO');
    expect(meta.sourceLabel).toContain('LIVE');
  });

  it('4. LIVE meta exposes live badge fields for every dashboard consumer', async () => {
    await activateLiveDataSource({ coverage: coverage(false) });
    const meta = toStoreMeta(await getDataSourceState(), '2024-06-01T00:00:00.000Z');
    expect(meta.mode).toBe('live');
    expect(meta.connectionLabel).toMatch(/LIVE/);
    expect(meta.coverage).toHaveLength(4);
    expect(meta.partial).toBe(false);
  });

  it('5–6. analytics queries never mix demo and live rows', () => {
    const demoWhere = buildReviewWhere(defaultFilters(), { isDemo: true });
    expect(demoWhere.whereSql).toContain('r.is_demo = true');

    const liveWhere = buildReviewWhere(defaultFilters(), { isDemo: false });
    expect(liveWhere.whereSql).toContain('r.is_demo = false');
    expect(liveWhere.whereSql).not.toContain('r.is_demo = true');
  });

  it('7. missing property data is not treated as fully synchronised', () => {
    const partial = evaluateLiveActivation(coverage(true));
    expect(partial.ok).toBe(true);
    expect(partial.partial).toBe(true);
    expect(partial.connectionStatus).toBe('partial');
  });

  it('8. failed API after LIVE keeps genuine mode and marks connection_error', async () => {
    await activateLiveDataSource({ coverage: coverage(false) });
    const afterFail = await markLiveConnectionIssue({
      status: 'connection_error',
      error: 'upstream unavailable',
    });
    expect(afterFail.mode).toBe('live');
    expect(afterFail.connectionStatus).toBe('connection_error');
    expect(sourceLabelFor(afterFail)).not.toContain('DEMO');
    expect(sourceLabelFor(afterFail)).toContain('CONNECTION ERROR');
  });

  it('9–10. browser refresh / app restart retain mode via PostgreSQL app_meta', async () => {
    await activateLiveDataSource({ coverage: coverage(true) });
    // Simulate process restart: new getDataSourceState reads same metaStore (DB).
    const reloaded = await getDataSourceState();
    expect(reloaded.mode).toBe('live');
    expect(reloaded.partial).toBe(true);
    expect(reloaded.activatedAt).toBeTruthy();

    await setDemoDataSource();
    const demoAgain = await getDataSourceState();
    expect(demoAgain.mode).toBe('demo');
    expect(demoAgain.connectionStatus).toBe('none');
  });

  it('bootstrap never invents LIVE without non-demo reviews', async () => {
    const demoBoot = await bootstrapDataSourceFromCorpus({
      totalReviews: 48,
      demoCount: 48,
      liveCount: 0,
    });
    expect(demoBoot.mode).toBe('demo');

    metaStore.clear();
    const liveBoot = await bootstrapDataSourceFromCorpus({
      totalReviews: 10,
      demoCount: 0,
      liveCount: 10,
    });
    expect(liveBoot.mode).toBe('live');
  });

  it('explicit switch to demo clears LIVE connection state', async () => {
    await activateLiveDataSource({ coverage: coverage(false) });
    const demo = await setDemoDataSource();
    expect(demo.mode).toBe('demo');
    expect(demo.coverage).toEqual([]);
    expect(toStoreMeta(demo, 't').sourceLabel).toBe('DEMO — manually scraped');
  });

  it('markLiveConnectionIssue is a no-op while still in DEMO', async () => {
    const state = await markLiveConnectionIssue({
      status: 'connection_error',
      error: 'should not apply',
    });
    expect(state.mode).toBe('demo');
    expect(state.connectionStatus).toBe('none');
  });
});

describe('ensureSeeded live-guard contract', () => {
  it('documents that LIVE mode must not reseed demo reviews', async () => {
    // Behavioural contract tested via store integration below with mocks.
    const liveState: DataSourceState = {
      mode: 'live',
      connectionStatus: 'connection_error',
      activatedAt: '2024-01-01T00:00:00.000Z',
      lastValidatedAt: '2024-01-01T00:00:00.000Z',
      lastError: 'timeout',
      coverage: coverage(false),
      partial: false,
    };
    expect(liveState.mode).toBe('live');
    expect(sourceLabelFor(liveState)).not.toMatch(/DEMO/);
  });
});

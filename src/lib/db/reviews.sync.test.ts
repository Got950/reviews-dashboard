import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReviewRecord } from '@/lib/types/reviews';

const state = {
  reviews: [] as ReviewRecord[],
  sentiments: 0,
  aspects: 0,
  began: false,
  rolledBack: false,
  committed: false,
};

vi.mock('@/lib/data/data-source', () => ({
  bootstrapDataSourceFromCorpus: vi.fn(async (input: { liveCount: number }) => ({
    mode: input.liveCount > 0 ? 'live' : 'demo',
    connectionStatus: input.liveCount > 0 ? 'connected' : 'none',
    activatedAt: input.liveCount > 0 ? new Date().toISOString() : null,
    lastValidatedAt: null,
    lastError: null,
    coverage: [],
    partial: false,
  })),
  getDataSourceState: vi.fn(async () => ({
    mode: 'demo',
    connectionStatus: 'none',
    activatedAt: null,
    lastValidatedAt: null,
    lastError: null,
    coverage: [],
    partial: false,
  })),
  setDemoDataSource: vi.fn(async () => ({
    mode: 'demo',
    connectionStatus: 'none',
    activatedAt: null,
    lastValidatedAt: null,
    lastError: null,
    coverage: [],
    partial: false,
  })),
  toStoreMeta: vi.fn((state: { mode: string }, updatedAt: string) => ({
    isDemo: state.mode === 'demo',
    mode: state.mode,
    sourceLabel: state.mode === 'demo' ? 'DEMO — manually scraped' : 'LIVE DATA',
    connectionStatus: state.mode === 'demo' ? 'none' : 'connected',
    connectionLabel: state.mode === 'demo' ? 'DEMO — manually scraped' : 'LIVE DATA',
    partial: false,
    coverage: [],
    lastError: null,
    updatedAt,
  })),
}));

vi.mock('@/lib/db/pool', () => ({
  query: vi.fn(async (sql: string) => {
    if (sql.includes('COUNT(*)') && sql.includes('is_demo')) {
      const total = state.reviews.length;
      const demoCount = state.reviews.filter((r) => r.isDemo).length;
      const liveCount = state.reviews.filter((r) => !r.isDemo).length;
      return {
        rows: [
          {
            total: String(total),
            demo_count: String(demoCount),
            live_count: String(liveCount),
            updated_at: new Date(),
          },
        ],
      };
    }
    if (sql.includes('FROM app_meta')) {
      return { rows: [] };
    }
    if (sql.includes('INSERT INTO app_meta')) {
      return { rows: [] };
    }
    if (sql.includes('FROM reviews ORDER BY')) {
      return { rows: state.reviews.map(toRow) };
    }
    return { rows: [] };
  }),
  withTransaction: vi.fn(async (fn: (client: unknown) => Promise<unknown>) => {
    state.began = true;
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        if (sql.startsWith('INSERT INTO reviews')) {
          state.reviews.push(fromInsert(params!));
          return { rows: [] };
        }
        if (sql.startsWith('UPDATE reviews SET')) {
          const propertyId = params![0] as string;
          const sourceReviewId = params![1] as string;
          const idx = state.reviews.findIndex(
            (r) => r.propertyId === propertyId && r.sourceReviewId === sourceReviewId
          );
          if (idx >= 0) {
            state.reviews[idx] = {
              ...state.reviews[idx]!,
              text: params![5] as string,
              rating: params![9] as number | null,
              isDemo: false,
            };
          }
          return { rows: [] };
        }
        if (
          sql.includes('DELETE FROM reviews') ||
          sql.includes('DELETE FROM ai_insights') ||
          sql.includes('DELETE FROM booking_property_scores') ||
          sql.includes('DELETE FROM booking_sync_cursors') ||
          sql.includes('UPDATE properties SET')
        ) {
          if (sql.includes('DELETE FROM reviews')) state.reviews = [];
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO sentiment_analyses')) {
          state.sentiments += 1;
          return { rows: [] };
        }
        if (sql.includes('DELETE FROM aspect_analyses')) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO aspect_analyses')) {
          state.aspects += 1;
          return { rows: [] };
        }
        return { rows: [] };
      },
    };

    try {
      const result = await fn(client);
      state.committed = true;
      return result;
    } catch (err) {
      state.rolledBack = true;
      state.committed = false;
      throw err;
    }
  }),
}));

import { upsertSyncedReviews } from '@/lib/db/reviews';

function sample(partial?: Partial<ReviewRecord>): ReviewRecord {
  return {
    id: 'bcom-1',
    propertyId: 'azzurro-potts-point',
    source: 'Booking.com',
    sourceReviewId: 'src-1',
    sourceUrl: null,
    reviewDate: '2024-01-01',
    submittedAt: '2024-01-01T10:00:00.000Z',
    text: 'Lovely stay',
    positiveText: 'Lovely stay',
    negativeText: null,
    language: 'en',
    rating: 9,
    ratingScaleMax: 10,
    reviewerName: 'Sam',
    ingestedAt: '2024-01-02T10:00:00.000Z',
    isDemo: false,
    ...partial,
  };
}

function toRow(r: ReviewRecord) {
  return {
    id: r.id,
    property_id: r.propertyId,
    source: r.source,
    source_review_id: r.sourceReviewId,
    source_url: r.sourceUrl,
    review_date: r.reviewDate,
    submitted_at: r.submittedAt,
    text: r.text,
    positive_text: r.positiveText,
    negative_text: r.negativeText,
    language: r.language,
    rating: r.rating,
    rating_scale_max: r.ratingScaleMax,
    reviewer_name: r.reviewerName,
    ingested_at: r.ingestedAt,
    is_demo: r.isDemo,
    raw: r.raw ?? null,
  };
}

function fromInsert(params: unknown[]): ReviewRecord {
  return {
    id: params[0] as string,
    propertyId: params[1] as string,
    source: params[2] as ReviewRecord['source'],
    sourceReviewId: params[3] as string | null,
    sourceUrl: params[4] as string | null,
    reviewDate: (params[5] as string) || '',
    submittedAt: params[6] as string,
    text: params[7] as string,
    positiveText: params[8] as string | null,
    negativeText: params[9] as string | null,
    language: params[10] as string | null,
    rating: params[11] as number | null,
    ratingScaleMax: params[12] as number,
    reviewerName: params[13] as string | null,
    ingestedAt: params[14] as string,
    isDemo: params[15] as boolean,
    propertyReplyText: (params[16] as string | null) ?? null,
    propertyReplyUpdatedAt: (params[17] as string | null) ?? null,
  };
}

describe('upsertSyncedReviews', () => {
  beforeEach(() => {
    state.reviews = [];
    state.sentiments = 0;
    state.aspects = 0;
    state.began = false;
    state.rolledBack = false;
    state.committed = false;
  });

  it('inserts new reviews and analyses them once', async () => {
    const { report, changed } = await upsertSyncedReviews([sample()]);
    expect(changed).toBe(true);
    expect(report.imported).toBe(1);
    expect(report.duplicates).toBe(0);
    expect(state.reviews).toHaveLength(1);
    expect(state.sentiments).toBe(1);
    expect(state.committed).toBe(true);
  });

  it('detects duplicates by source review id + property', async () => {
    state.reviews = [sample()];
    const { report, changed } = await upsertSyncedReviews([sample()]);
    expect(changed).toBe(false);
    expect(report.duplicates).toBe(1);
    expect(report.imported).toBe(0);
    expect(report.updated).toBe(0);
  });

  it('updates changed reviews and reanalyses only those', async () => {
    state.reviews = [sample()];
    const { report } = await upsertSyncedReviews([
      sample({ text: 'Updated text', rating: 7 }),
    ]);
    expect(report.updated).toBe(1);
    expect(report.imported).toBe(0);
    expect(state.reviews[0]!.text).toBe('Updated text');
    expect(state.sentiments).toBe(1);
  });

  it('rolls back when the transactional batch fails', async () => {
    const { withTransaction } = await import('@/lib/db/pool');
    vi.mocked(withTransaction).mockImplementationOnce(async () => {
      state.began = true;
      state.rolledBack = true;
      throw new Error('constraint violation');
    });

    await expect(upsertSyncedReviews([sample()])).rejects.toThrow(/constraint/);
    expect(state.rolledBack).toBe(true);
  });
});

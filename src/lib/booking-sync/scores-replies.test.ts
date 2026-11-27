import { describe, expect, it, vi, afterEach } from 'vitest';
import { loadBookingSyncConfig } from '@/lib/booking-sync/config';
import {
  ConnectivityBookingProvider,
  validateConnectivityReplyResponse,
  validateConnectivityScores,
} from '@/lib/booking-sync/providers/connectivity';
import { canReplyToReview } from '@/lib/db/booking-replies';
import { scoreContentHash } from '@/lib/db/booking-scores';

const documentedScores = {
  meta: { ruid: 'abc' },
  errors: [],
  warnings: [],
  data: {
    scores: {
      review_score: { score: 8.798955, review_count: 486 },
      clean: { review_count: 485, score: 9.247422 },
      location: { review_count: 480, score: 8.09375 },
      comfort: { review_count: 483, score: 8.431677 },
      value: { review_count: 484, score: 8.817149 },
    },
  },
};

describe('official scores validation', () => {
  it('maps documented aggregated score response', () => {
    const scores = validateConnectivityScores(documentedScores, '1234567890');
    expect(scores.reviewScore).toBeCloseTo(8.798955);
    expect(scores.reviewCount).toBe(486);
    expect(scores.categories.clean?.score).toBeCloseTo(9.247422);
  });

  it('rejects invalid score payloads', () => {
    expect(() => validateConnectivityScores({ nope: true }, '1')).toThrow(/Invalid/);
  });

  it('hashes score content for duplicate snapshot prevention', () => {
    const a = validateConnectivityScores(documentedScores, '1');
    const b = validateConnectivityScores(documentedScores, '1');
    expect(scoreContentHash(a)).toBe(scoreContentHash(b));
  });
});

describe('reply validation and submission response', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('blocks score-only and demo reviews', () => {
    expect(
      canReplyToReview({
        text: '',
        positiveText: null,
        negativeText: null,
        isDemo: false,
        sourceReviewId: 'abc',
      }).ok
    ).toBe(false);

    expect(
      canReplyToReview({
        text: 'Nice stay',
        positiveText: 'Nice stay',
        negativeText: null,
        isDemo: true,
        sourceReviewId: 'abc',
      }).ok
    ).toBe(false);
  });

  it('allows genuine written reviews', () => {
    expect(
      canReplyToReview({
        text: 'Nice stay',
        positiveText: 'Nice stay',
        negativeText: null,
        isDemo: false,
        sourceReviewId: 'abc',
      })
    ).toEqual({ ok: true });
  });

  it('treats empty errors array as successful Booking.com acceptance', () => {
    const result = validateConnectivityReplyResponse({
      meta: { ruid: 'ruid-1' },
      warnings: [],
      errors: [],
    });
    expect(result.ok).toBe(true);
    expect(result.ruid).toBe('ruid-1');
  });

  it('posts documented reply payload and refreshes expired JWT', async () => {
    const fetchMock = vi.fn();
    // 1) initial token exchange (first getAccessToken)
    // 2) reply → 401
    // 3) token re-exchange after cache clear
    // 4) reply retry success
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ jwt: 'old-jwt', ruid: 'auth' }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ message: 'expired' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ jwt: 'fresh-jwt', ruid: 'auth' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ meta: { ruid: 'reply-ruid' }, errors: [], warnings: [] }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const cfg = {
      ...loadBookingSyncConfig({
        ...process.env,
        BOOKING_PROVIDER: 'connectivity',
        BOOKING_CLIENT_ID: 'cid',
        BOOKING_CLIENT_SECRET: 'csecret',
        BOOKING_API_KEY: '',
        BOOKING_RATE_LIMIT_MS: '0',
      }),
      apiKey: null,
      clientId: 'cid',
      clientSecret: 'csecret',
      rateLimitMs: 0,
      maxRetries: 2,
    };

    const provider = new ConnectivityBookingProvider(cfg);
    const result = await provider.postReviewReply({
      bookingPropertyId: '1234567890',
      sourceReviewId: 'phnszuv23KI',
      reply: 'Thanks for your review!',
    });

    expect(result.ok).toBe(true);
    expect(result.ruid).toBe('reply-ruid');

    const replyCalls = fetchMock.mock.calls.filter(
      (c) => String(c[0]).includes('/reviews/phnszuv23KI') && c[1]?.method === 'POST'
    );
    expect(replyCalls.length).toBeGreaterThanOrEqual(1);
    expect(JSON.parse(String(replyCalls[0]![1].body))).toEqual({
      reply: 'Thanks for your review!',
    });
  });

  it('fetches documented score endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => documentedScores,
    });
    vi.stubGlobal('fetch', fetchMock);

    const cfg = {
      ...loadBookingSyncConfig({
        ...process.env,
        BOOKING_PROVIDER: 'connectivity',
        BOOKING_API_KEY: 'test-jwt',
        BOOKING_RATE_LIMIT_MS: '0',
      }),
      rateLimitMs: 0,
    };
    const provider = new ConnectivityBookingProvider(cfg);
    const scores = await provider.fetchPropertyScores('1234567890');
    expect(scores.reviewCount).toBe(486);
    expect(String(fetchMock.mock.calls[0]![0])).toContain(
      '/properties/1234567890/score'
    );
  });
});

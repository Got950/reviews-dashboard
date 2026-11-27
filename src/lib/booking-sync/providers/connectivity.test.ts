import { describe, expect, it, vi, afterEach } from 'vitest';
import { loadBookingSyncConfig } from '@/lib/booking-sync/config';
import {
  ConnectivityBookingProvider,
  mapConnectivityReview,
  validateConnectivityPage,
} from '@/lib/booking-sync/providers/connectivity';

const documentedPage = {
  errors: [],
  warnings: [],
  meta: {
    next_page:
      'https://supply-xml.booking.com/review-api/properties/1234567890/reviews?from_date=2018-05-01&cursor=abc',
  },
  data: {
    reviews: [
      {
        review_id: 'Qr-j8xe_5As',
        created_timestamp: '2018-05-13 12:16:33',
        last_change_timestamp: '2018-05-13 12:16:33',
        content: {
          language_code: 'en',
          headline: 'A room on the canal...',
          positive: 'It was great',
          negative: 'Noise',
        },
        scoring: { review_score: 9.5 },
        reviewer: { name: 'John', country_code: 'fr' },
        reply: {
          text: 'Thank you for your review!',
          last_change_timestamp: '2018-05-15 10:23:57',
        },
      },
      {
        review_id: '9dC4PAoRI_w',
        created_timestamp: '2018-06-13 12:16:33',
        content: null,
        scoring: { review_score: 10 },
        reviewer: null,
      },
    ],
  },
};

describe('connectivity provider validation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('validates documented response shape', () => {
    const page = validateConnectivityPage(documentedPage, '1234567890');
    expect(page.reviews).toHaveLength(2);
    expect(page.nextPageUrl).toContain('cursor=abc');
    expect(page.reviews[0]!.sourceReviewId).toBe('Qr-j8xe_5As');
    expect(page.reviews[0]!.positiveText).toBe('It was great');
    expect(page.reviews[0]!.propertyReplyText).toBe('Thank you for your review!');
    expect(page.reviews[1]!.reviewerName).toBeNull();
    expect(page.reviews[1]!.propertyReplyText).toBeNull();
  });

  it('rejects invalid payloads', () => {
    expect(() => validateConnectivityPage({ nope: true }, '1')).toThrow(/Invalid/);
  });

  it('maps individual reviews without inventing fields', () => {
    const mapped = mapConnectivityReview(documentedPage.data.reviews[0], '123');
    expect(mapped?.sourceUrl).toBeNull();
    expect(mapped?.rating).toBe(9.5);
    expect(mapped?.language).toBe('en');
  });

  it('retries temporary failures then succeeds', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => ({}),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => documentedPage,
      });
    vi.stubGlobal('fetch', fetchMock);

    const cfg = {
      ...loadBookingSyncConfig({
        ...process.env,
        BOOKING_PROVIDER: 'connectivity',
        BOOKING_API_KEY: 'test-jwt',
        BOOKING_MAX_RETRIES: '2',
        BOOKING_RATE_LIMIT_MS: '0',
        BOOKING_REQUEST_TIMEOUT_MS: '5000',
      }),
      maxRetries: 2,
      rateLimitMs: 0,
    };

    const provider = new ConnectivityBookingProvider(cfg);
    const page = await provider.fetchReviewsPage({
      bookingPropertyId: '1234567890',
      fromDate: '2018-05-01',
    });
    expect(page.reviews).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('fails after exhausting retries', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({}),
    });
    vi.stubGlobal('fetch', fetchMock);

    const cfg = {
      ...loadBookingSyncConfig({
        ...process.env,
        BOOKING_PROVIDER: 'connectivity',
        BOOKING_API_KEY: 'test-jwt',
        BOOKING_RATE_LIMIT_MS: '0',
      }),
      maxRetries: 1,
      rateLimitMs: 0,
    };

    const provider = new ConnectivityBookingProvider(cfg);
    await expect(
      provider.fetchReviewsPage({ bookingPropertyId: '1234567890' })
    ).rejects.toThrow(/Temporary provider error|Provider request failed/);
  });
});

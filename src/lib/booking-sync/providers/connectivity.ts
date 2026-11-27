import { z } from 'zod';
import type { BookingSyncEnvConfig } from '@/lib/booking-sync/config';
import type {
  BookingReviewProvider,
  FetchReviewsInput,
  FetchReviewsPage,
  PostReplyInput,
  PostReplyResult,
  ProviderPropertyScores,
  ProviderReview,
  ProviderScoreCategory,
} from '@/lib/booking-sync/types';

const contentSchema = z
  .object({
    language_code: z.string().nullable().optional(),
    headline: z.string().nullable().optional(),
    positive: z.string().nullable().optional(),
    negative: z.string().nullable().optional(),
  })
  .nullable()
  .optional();

const scoringSchema = z
  .object({
    review_score: z.number().nullable().optional(),
  })
  .nullable()
  .optional();

const reviewerSchema = z
  .object({
    name: z.string().nullable().optional(),
    country_code: z.string().nullable().optional(),
  })
  .nullable()
  .optional();

const replySchema = z
  .object({
    text: z.string().nullable().optional(),
    last_change_timestamp: z.string().nullable().optional(),
  })
  .nullable()
  .optional();

const providerReviewSchema = z.object({
  review_id: z.string().min(1),
  created_timestamp: z.string().min(1),
  last_change_timestamp: z.string().nullable().optional(),
  content: contentSchema,
  scoring: scoringSchema,
  reviewer: reviewerSchema,
  // Documented sample uses `reply`; single-review sample also shows `response`.
  reply: replySchema,
  response: replySchema,
});

const pageResponseSchema = z.object({
  errors: z.array(z.unknown()).optional(),
  warnings: z.array(z.unknown()).optional(),
  meta: z
    .object({
      next_page: z.string().nullable().optional(),
      ruid: z.string().optional(),
    })
    .optional(),
  data: z
    .object({
      reviews: z.array(z.unknown()).optional(),
    })
    .nullable()
    .optional(),
});

const scoreEntrySchema = z
  .object({
    score: z.number().nullable().optional(),
    review_count: z.number().nullable().optional(),
  })
  .nullable()
  .optional();

const scoresResponseSchema = z.object({
  errors: z.array(z.unknown()).optional(),
  warnings: z.array(z.unknown()).optional(),
  meta: z.object({ ruid: z.string().optional() }).optional(),
  data: z
    .object({
      scores: z.record(z.string(), scoreEntrySchema).optional(),
    })
    .nullable()
    .optional(),
});

const replyResponseSchema = z.object({
  errors: z.array(z.unknown()).optional(),
  warnings: z.array(z.unknown()).optional(),
  meta: z.object({ ruid: z.string().optional() }).optional(),
});

const tokenResponseSchema = z.object({
  jwt: z.string().min(1),
  ruid: z.string().optional(),
});

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mapScoreEntry(entry: z.infer<typeof scoreEntrySchema>): ProviderScoreCategory {
  if (!entry) return { score: null, reviewCount: null };
  return {
    score: typeof entry.score === 'number' && Number.isFinite(entry.score) ? entry.score : null,
    reviewCount:
      typeof entry.review_count === 'number' && Number.isFinite(entry.review_count)
        ? entry.review_count
        : null,
  };
}

export function mapConnectivityReview(
  raw: unknown,
  bookingPropertyId: string
): ProviderReview | null {
  const parsed = providerReviewSchema.safeParse(raw);
  if (!parsed.success) return null;
  const row = parsed.data;
  const content = row.content ?? null;
  const scoring = row.scoring ?? null;
  const reviewer = row.reviewer ?? null;
  const reply = row.reply ?? row.response ?? null;

  return {
    sourceReviewId: row.review_id,
    bookingPropertyId,
    reviewerName: reviewer?.name?.trim() || null,
    createdAt: row.created_timestamp,
    lastChangedAt: row.last_change_timestamp ?? null,
    rating:
      typeof scoring?.review_score === 'number' && Number.isFinite(scoring.review_score)
        ? scoring.review_score
        : null,
    ratingScaleMax: 10,
    positiveText: content?.positive?.trim() || null,
    negativeText: content?.negative?.trim() || null,
    headline: content?.headline?.trim() || null,
    language: content?.language_code?.trim() || null,
    sourceUrl: null,
    propertyReplyText: reply?.text?.trim() || null,
    propertyReplyUpdatedAt: reply?.last_change_timestamp ?? null,
    raw: raw as Record<string, unknown>,
  };
}

export function validateConnectivityPage(
  payload: unknown,
  bookingPropertyId: string
): FetchReviewsPage {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Invalid Connectivity Review API response shape');
  }
  const raw = payload as Record<string, unknown>;
  if (!('data' in raw)) {
    throw new Error('Invalid Connectivity Review API response shape');
  }

  const parsed = pageResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error('Invalid Connectivity Review API response shape');
  }
  if (parsed.data.errors && parsed.data.errors.length > 0) {
    throw new Error('Connectivity Review API returned errors');
  }

  const reviews: ProviderReview[] = [];
  for (const item of parsed.data.data?.reviews ?? []) {
    const mapped = mapConnectivityReview(item, bookingPropertyId);
    if (mapped) reviews.push(mapped);
  }

  return {
    reviews,
    nextPageUrl: parsed.data.meta?.next_page?.trim() || null,
  };
}

export function validateConnectivityScores(
  payload: unknown,
  bookingPropertyId: string
): ProviderPropertyScores {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Invalid Connectivity score API response shape');
  }
  const raw = payload as Record<string, unknown>;
  if (!('data' in raw)) {
    throw new Error('Invalid Connectivity score API response shape');
  }

  const parsed = scoresResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error('Invalid Connectivity score API response shape');
  }
  if (parsed.data.errors && parsed.data.errors.length > 0) {
    throw new Error('Connectivity score API returned errors');
  }

  const scores = parsed.data.data?.scores ?? {};
  const categories: Record<string, ProviderScoreCategory> = {};
  for (const [key, value] of Object.entries(scores)) {
    categories[key] = mapScoreEntry(value);
  }

  const overall = categories.review_score ?? { score: null, reviewCount: null };

  return {
    bookingPropertyId,
    reviewScore: overall.score,
    reviewCount: overall.reviewCount,
    categories,
    raw: raw,
  };
}

export function validateConnectivityReplyResponse(payload: unknown): PostReplyResult {
  const parsed = replyResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error('Invalid Connectivity reply API response shape');
  }
  const errors = parsed.data.errors ?? [];
  return {
    ok: errors.length === 0,
    ruid: parsed.data.meta?.ruid ?? null,
    errors,
    warnings: parsed.data.warnings ?? [],
  };
}

/**
 * Authorised Booking.com Connectivity Guest Review API provider.
 * Documented endpoints only:
 * - POST token exchange
 * - GET /properties/{hotel_id}/reviews
 * - GET /properties/{hotel_id}/score
 * - POST /properties/{hotel_id}/reviews/{review_id}
 */
export class ConnectivityBookingProvider implements BookingReviewProvider {
  readonly name = 'connectivity' as const;
  private cachedJwt: { token: string; expiresAtMs: number } | null = null;

  constructor(private readonly cfg: BookingSyncEnvConfig) {}

  isLiveEnabled(): boolean {
    if (this.cfg.apiKey) return true;
    return Boolean(this.cfg.clientId && this.cfg.clientSecret);
  }

  /** Exchange credentials / confirm JWT before collection. */
  async verifyCredentials(): Promise<void> {
    this.assertLive();
    await this.getAccessToken();
  }

  async fetchReviewsPage(input: FetchReviewsInput): Promise<FetchReviewsPage> {
    this.assertLive();
    const url =
      input.nextPageUrl?.trim() ||
      `${this.cfg.apiBaseUrl}/properties/${encodeURIComponent(input.bookingPropertyId)}/reviews` +
        `?limit=${input.limit ?? this.cfg.pageLimit}` +
        (input.fromDate ? `&from_date=${encodeURIComponent(input.fromDate)}` : '');

    const json = await this.requestJson(url, { method: 'GET' });
    return validateConnectivityPage(json, input.bookingPropertyId);
  }

  async fetchPropertyScores(bookingPropertyId: string): Promise<ProviderPropertyScores> {
    this.assertLive();
    const url = `${this.cfg.apiBaseUrl}/properties/${encodeURIComponent(bookingPropertyId)}/score`;
    const json = await this.requestJson(url, { method: 'GET' });
    return validateConnectivityScores(json, bookingPropertyId);
  }

  async postReviewReply(input: PostReplyInput): Promise<PostReplyResult> {
    this.assertLive();
    const reply = input.reply.trim();
    if (!reply) {
      throw new Error('Reply text is required');
    }

    const url =
      `${this.cfg.apiBaseUrl}/properties/${encodeURIComponent(input.bookingPropertyId)}` +
      `/reviews/${encodeURIComponent(input.sourceReviewId)}`;

    const json = await this.requestJson(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reply }),
    });
    return validateConnectivityReplyResponse(json);
  }

  private assertLive(): void {
    if (!this.isLiveEnabled()) {
      throw new Error(
        'Connectivity provider is not configured. Set BOOKING_CLIENT_ID + BOOKING_CLIENT_SECRET (or BOOKING_API_KEY).'
      );
    }
  }

  private async getAccessToken(): Promise<string> {
    if (this.cfg.apiKey) return this.cfg.apiKey;

    const now = Date.now();
    if (this.cachedJwt && this.cachedJwt.expiresAtMs > now + 60_000) {
      return this.cachedJwt.token;
    }

    const body = JSON.stringify({
      client_id: this.cfg.clientId,
      client_secret: this.cfg.clientSecret,
    });

    const json = await this.requestJson(this.cfg.authUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      skipAuth: true,
    });

    const parsed = tokenResponseSchema.safeParse(json);
    if (!parsed.success) {
      throw new Error('Invalid token exchange response');
    }

    // Documented JWT lifetime is one hour — refresh before expiry.
    this.cachedJwt = {
      token: parsed.data.jwt,
      expiresAtMs: now + 55 * 60_000,
    };
    return parsed.data.jwt;
  }

  /** Expose token acquisition for unit tests of refresh behaviour. */
  async exchangeAccessTokenForTests(): Promise<string> {
    return this.getAccessToken();
  }

  clearCachedTokenForTests(): void {
    this.cachedJwt = null;
  }

  private async requestJson(
    url: string,
    opts: {
      method: string;
      headers?: Record<string, string>;
      body?: string;
      skipAuth?: boolean;
    }
  ): Promise<unknown> {
    let attempt = 0;
    let lastError: Error | null = null;

    while (attempt <= this.cfg.maxRetries) {
      attempt += 1;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.cfg.requestTimeoutMs);

      try {
        if (this.cfg.rateLimitMs > 0 && attempt === 1) {
          await sleep(this.cfg.rateLimitMs);
        }

        const headers: Record<string, string> = { ...(opts.headers ?? {}) };
        if (!opts.skipAuth) {
          const token = await this.getAccessToken();
          headers.Authorization = `Bearer ${token}`;
        }

        const res = await fetch(url, {
          method: opts.method,
          headers,
          body: opts.body,
          signal: controller.signal,
        });

        if (res.status === 429 || res.status >= 500) {
          lastError = new Error(`Temporary provider error (HTTP ${res.status})`);
          const backoff = Math.min(8_000, 500 * 2 ** (attempt - 1));
          await sleep(backoff);
          continue;
        }

        if (res.status === 401 && !opts.skipAuth) {
          this.cachedJwt = null;
          lastError = new Error('Provider authentication failed');
          if (attempt <= this.cfg.maxRetries) {
            await sleep(500);
            continue;
          }
          throw lastError;
        }

        if (!res.ok) {
          throw new Error(`Provider request failed (HTTP ${res.status})`);
        }

        return await res.json();
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          lastError = new Error('Provider request timed out');
        } else if (err instanceof Error) {
          lastError = err;
        } else {
          lastError = new Error('Provider request failed');
        }

        if (attempt > this.cfg.maxRetries) break;
        const backoff = Math.min(8_000, 500 * 2 ** (attempt - 1));
        await sleep(backoff);
      } finally {
        clearTimeout(timer);
      }
    }

    throw lastError ?? new Error('Provider request failed');
  }
}

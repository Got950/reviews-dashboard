import { z } from 'zod';
import { ASPECT_TAXONOMY } from '@/lib/aspects/taxonomy';
import type { DashboardFilters, SortDir, SortKey } from '@/lib/types/reviews';

const aspectIds = ASPECT_TAXONOMY.map((a) => a.id) as [string, ...string[]];

export const sentimentFilterSchema = z.enum(['all', 'positive', 'neutral', 'negative']);
export const aspectFilterSchema = z.union([z.literal('all'), z.enum(aspectIds as [string, ...string[]])]);
export const sortKeySchema = z.enum(['date', 'rating', 'sentiment', 'property']);
export const sortDirSchema = z.enum(['asc', 'desc']);

export const dashboardFiltersSchema = z.object({
  propertyId: z.string().min(1).default('all'),
  dateFrom: z.string().optional().default(''),
  dateTo: z.string().optional().default(''),
  sentiment: sentimentFilterSchema.default('all'),
  minRating: z.coerce.number().min(0).max(10).default(0),
  maxRating: z.coerce.number().min(0).max(10).default(10),
  aspect: aspectFilterSchema.default('all'),
  search: z.string().optional().default(''),
});

export const reviewListQuerySchema = dashboardFiltersSchema.extend({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
  sort: sortKeySchema.default('date'),
  dir: sortDirSchema.default('desc'),
  reviewId: z.string().optional(),
});

export type ReviewListQuery = z.infer<typeof reviewListQuerySchema>;

export function tryParseFilters(input: unknown):
  | { ok: true; data: DashboardFilters }
  | { ok: false; error: string } {
  const parsed = dashboardFiltersSchema.safeParse(input ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues.map((i) => i.message).join('; '),
    };
  }
  return {
    ok: true,
    data: {
      propertyId: parsed.data.propertyId || 'all',
      dateFrom: parsed.data.dateFrom ?? '',
      dateTo: parsed.data.dateTo ?? '',
      sentiment: parsed.data.sentiment,
      minRating: parsed.data.minRating,
      maxRating: parsed.data.maxRating,
      aspect: parsed.data.aspect as DashboardFilters['aspect'],
      search: parsed.data.search ?? '',
    },
  };
}

/** Prefer tryParseFilters for request boundaries; this keeps a safe default for already-validated shapes. */
export function filtersFromUnknown(input: unknown): DashboardFilters {
  const parsed = tryParseFilters(input);
  if (!parsed.ok) {
    return {
      propertyId: 'all',
      dateFrom: '',
      dateTo: '',
      sentiment: 'all',
      minRating: 0,
      maxRating: 10,
      aspect: 'all',
      search: '',
    };
  }
  return parsed.data;
}

export function parseReviewListQuery(searchParams: URLSearchParams): {
  ok: true;
  data: ReviewListQuery;
} | {
  ok: false;
  error: string;
} {
  const raw = Object.fromEntries(searchParams.entries());
  const parsed = reviewListQuerySchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') };
  }
  return { ok: true, data: parsed.data };
}

export function parseAnalyticsQuery(searchParams: URLSearchParams): {
  ok: true;
  data: DashboardFilters;
} | {
  ok: false;
  error: string;
} {
  const raw = Object.fromEntries(searchParams.entries());
  const parsed = dashboardFiltersSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') };
  }
  return {
    ok: true,
    data: {
      propertyId: parsed.data.propertyId || 'all',
      dateFrom: parsed.data.dateFrom ?? '',
      dateTo: parsed.data.dateTo ?? '',
      sentiment: parsed.data.sentiment,
      minRating: parsed.data.minRating,
      maxRating: parsed.data.maxRating,
      aspect: parsed.data.aspect as DashboardFilters['aspect'],
      search: parsed.data.search ?? '',
    },
  };
}

export type { SortKey, SortDir };

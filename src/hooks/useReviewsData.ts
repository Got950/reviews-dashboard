'use client';

import { useQuery } from '@tanstack/react-query';
import type { PropertyConfig } from '@/data/properties';
import { getClientAccessHeaders } from '@/lib/api/client-headers';
import { defaultFilters } from '@/lib/analytics/compute';
import type {
  DashboardFilters,
  EnrichedReview,
  SortDir,
  SortKey,
} from '@/lib/types/reviews';

export type DataSourceMeta = {
  isDemo: boolean;
  mode: 'demo' | 'live';
  sourceLabel: string;
  connectionStatus:
    | 'none'
    | 'connected'
    | 'partial'
    | 'connection_error'
    | 'sync_delayed';
  connectionLabel: string;
  partial: boolean;
  coverage: {
    propertyId: string;
    propertyName: string;
    hasGenuineReviews: boolean;
    hasOfficialScores: boolean;
    lastSyncStatus: string | null;
    lastSyncAt: string | null;
    lastSyncError: string | null;
  }[];
  lastError: string | null;
  updatedAt: string;
};

export type AnalyticsResponse = {
  meta: DataSourceMeta;
  filters: DashboardFilters;
  properties: PropertyConfig[];
  kpis: {
    totalReviews: number;
    avgRating: number | null;
    sentiment: Record<'positive' | 'neutral' | 'negative', number>;
    sentimentPct: Record<'positive' | 'neutral' | 'negative', number> | null;
    analysedCount: number;
    weekOverWeek: import('@/lib/analytics/compute').WeekOverWeekRating;
  };
  trends: {
    rating: { period: string; avg: number | null; count: number }[];
    sentiment: {
      period: string;
      positive: number;
      neutral: number;
      negative: number;
      total: number;
    }[];
  };
  ratingDistribution: { bucket: string; count: number }[];
  aspects: ReturnType<typeof import('@/lib/analytics/compute').aspectStats>;
  aspectViews: ReturnType<typeof import('@/lib/analytics/compute').buildAspectViews>;
  comparison: ReturnType<typeof import('@/lib/analytics/compute').propertyComparison>;
  comparisonCharts: ReturnType<typeof import('@/lib/analytics/compute').buildComparisonCharts>;
};

export type ReviewsPageResponse = {
  reviews: EnrichedReview[];
  properties: PropertyConfig[];
  meta: DataSourceMeta;
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  filters: DashboardFilters;
  sort: { key: SortKey; dir: SortDir };
  focus: EnrichedReview | null;
};

function toParams(
  filters: DashboardFilters,
  extra?: Record<string, string | number | undefined>
): string {
  const p = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => {
    if (v !== '' && v != null) p.set(k, String(v));
  });
  if (extra) {
    Object.entries(extra).forEach(([k, v]) => {
      if (v !== '' && v != null) p.set(k, String(v));
    });
  }
  return p.toString();
}

/** Corpus revision — when this changes, all dashboard queries refetch. */
export function useDataSourceMeta() {
  return useQuery({
    queryKey: ['data-source'],
    queryFn: async (): Promise<DataSourceMeta> => {
      const res = await fetch('/api/data-source');
      if (!res.ok) throw new Error('Failed to load data-source status');
      const json = (await res.json()) as { meta: DataSourceMeta };
      return json.meta;
    },
    staleTime: 5_000,
    refetchOnWindowFocus: true,
  });
}

function useCorpusRevision(): string {
  const { data } = useDataSourceMeta();
  return data?.updatedAt ?? 'pending';
}

/** @deprecated Prefer useAnalytics / useReviewsPage — kept for transitional imports. */
export function useReviews() {
  const revision = useCorpusRevision();
  return useQuery({
    queryKey: ['reviews', 'legacy-full', revision],
    queryFn: async () => {
      const res = await fetch('/api/reviews?page=1&pageSize=100');
      if (!res.ok) throw new Error('Failed to load reviews');
      return res.json() as Promise<ReviewsPageResponse>;
    },
  });
}

export function useAnalytics(filters: DashboardFilters) {
  const revision = useCorpusRevision();
  return useQuery({
    queryKey: ['analytics', filters, revision],
    queryFn: async (): Promise<AnalyticsResponse> => {
      const res = await fetch(`/api/analytics?${toParams(filters)}`);
      if (!res.ok) throw new Error('Failed to load analytics');
      return res.json();
    },
  });
}

export function useReviewsPage(opts: {
  filters: DashboardFilters;
  page: number;
  pageSize?: number;
  sort: SortKey;
  dir: SortDir;
  reviewId?: string | null;
}) {
  const revision = useCorpusRevision();
  const pageSize = opts.pageSize ?? 10;
  return useQuery({
    queryKey: [
      'reviews',
      opts.filters,
      opts.page,
      pageSize,
      opts.sort,
      opts.dir,
      opts.reviewId,
      revision,
    ],
    queryFn: async (): Promise<ReviewsPageResponse> => {
      const res = await fetch(
        `/api/reviews?${toParams(opts.filters, {
          page: opts.page,
          pageSize,
          sort: opts.sort,
          dir: opts.dir,
          reviewId: opts.reviewId ?? undefined,
        })}`
      );
      if (!res.ok) throw new Error('Failed to load reviews');
      return res.json();
    },
  });
}

export function useInsights(filters: DashboardFilters, enabled = true) {
  const revision = useCorpusRevision();
  return useQuery({
    queryKey: ['insights', filters, revision],
    enabled,
    queryFn: async () => {
      const res = await fetch('/api/insights/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getClientAccessHeaders(),
        },
        body: JSON.stringify(filters),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || 'Failed to load insights');
      }
      return res.json();
    },
  });
}

export { defaultFilters };

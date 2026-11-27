'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { getActiveProperties, type PropertyConfig } from '@/data/properties';
import { defaultFilters } from '@/lib/analytics/compute';
import type { DashboardFilters } from '@/lib/types/reviews';
import DemoBanner from './DemoBanner';
import FilterBar from './FilterBar';
import { useAnalytics, type AnalyticsResponse } from '@/hooks/useReviewsData';

type RenderArgs = {
  filters: DashboardFilters;
  setFilters: (patch: Partial<DashboardFilters>) => void;
  resetFilters: () => void;
  analytics: AnalyticsResponse | undefined;
  properties: PropertyConfig[];
  meta: AnalyticsResponse['meta'] | undefined;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
};

function filtersFromSearchParams(search: URLSearchParams): DashboardFilters {
  const base = defaultFilters();
  return {
    ...base,
    propertyId: search.get('propertyId') ?? base.propertyId,
    dateFrom: search.get('dateFrom') ?? '',
    dateTo: search.get('dateTo') ?? '',
    sentiment: (search.get('sentiment') as DashboardFilters['sentiment']) || 'all',
    aspect: (search.get('aspect') as DashboardFilters['aspect']) || 'all',
    search: search.get('q') ?? '',
    minRating: Number(search.get('minRating') ?? 0),
  };
}

export default function DashboardShell({
  title,
  subtitle,
  children,
  showSearch = true,
}: {
  title: string;
  subtitle: string;
  showSearch?: boolean;
  children: (args: RenderArgs) => React.ReactNode;
}) {
  const search = useSearchParams();
  const urlKey = search.toString();
  const fromUrl = useMemo(() => filtersFromSearchParams(search), [search]);

  const [filters, setFiltersState] = useState<DashboardFilters>(fromUrl);

  // Keep filter state aligned when the URL query changes (links, back/forward).
  useEffect(() => {
    setFiltersState(filtersFromSearchParams(new URLSearchParams(urlKey)));
  }, [urlKey]);

  const setFilters = useCallback((patch: Partial<DashboardFilters>) => {
    setFiltersState((prev) => ({ ...prev, ...patch }));
  }, []);
  const resetFilters = useCallback(() => setFiltersState(defaultFilters()), []);

  const { data, isLoading, isError, error } = useAnalytics(filters);
  const properties = data?.properties ?? getActiveProperties();

  return (
    <>
      <div className="vc-page-header">
        <h1>{title}</h1>
        <p className="vc-helper hidden truncate md:block">{subtitle}</p>
      </div>

      <div className="vc-content space-y-4">
        {data?.meta ? (
          <DemoBanner
            mode={data.meta.mode}
            isDemo={data.meta.isDemo}
            sourceLabel={data.meta.sourceLabel}
            connectionStatus={data.meta.connectionStatus}
            connectionLabel={data.meta.connectionLabel}
            partial={data.meta.partial}
            lastError={data.meta.lastError}
            coverage={data.meta.coverage}
          />
        ) : null}

        <FilterBar
          filters={filters}
          properties={properties}
          onChange={setFilters}
          onReset={resetFilters}
          showSearch={showSearch}
        />

        {isError ? (
          <div className="azzurro-card p-4 text-sm" style={{ color: 'var(--vc-error)' }}>
            Failed to load data: {error?.message ?? 'Unknown error'}
          </div>
        ) : null}

        {isLoading && !data ? (
          <div className="azzurro-card p-6 text-sm" style={{ color: 'var(--vc-text-2)' }}>
            Loading review data…
          </div>
        ) : (
          children({
            filters,
            setFilters,
            resetFilters,
            analytics: data,
            properties,
            meta: data?.meta,
            isLoading,
            isError,
            error: error as Error | null,
          })
        )}
      </div>
    </>
  );
}

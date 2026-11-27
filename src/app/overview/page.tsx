'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import AspectPanel from '@/components/dashboard/AspectPanel';
import ComparisonCards from '@/components/dashboard/ComparisonCards';
import DashboardShell from '@/components/dashboard/DashboardShell';
import ImportPanel from '@/components/dashboard/ImportPanel';
import KpiGrid from '@/components/dashboard/KpiGrid';
import OfficialScoresPanel from '@/components/dashboard/OfficialScoresPanel';
import SyncStatusPanel from '@/components/dashboard/SyncStatusPanel';
import TrendCharts from '@/components/dashboard/TrendCharts';
import WeekOverWeekPanel from '@/components/dashboard/WeekOverWeekPanel';

function useDataToolsHash() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const sync = () => {
      const hash = window.location.hash;
      setOpen(hash === '#sync' || hash === '#import');
    };
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  useEffect(() => {
    if (!open) return;
    const id = window.location.hash.replace(/^#/, '');
    if (!id) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  return open;
}

function OverviewInner() {
  const showDataTools = useDataToolsHash();

  return (
    <DashboardShell
      title="Overview"
      subtitle="Portfolio KPIs, trends, and property comparison."
      showSearch={false}
    >
      {({ analytics, isLoading, filters }) => {
        const kpis = analytics?.kpis;
        const hasActiveFilter =
          Boolean(filters.dateFrom || filters.dateTo) || filters.propertyId !== 'all';

        return (
          <div className="space-y-5">
            {hasActiveFilter ? (
              <div className="text-xs text-[var(--text-muted)]">
                Active range:{' '}
                {filters.dateFrom || filters.dateTo
                  ? `${filters.dateFrom || '…'} → ${filters.dateTo || '…'}`
                  : 'All time'}
                {filters.propertyId !== 'all' ? ' · Property filter applied' : ''}
              </div>
            ) : null}

            <KpiGrid
              totalReviews={kpis?.totalReviews ?? 0}
              avgRating={kpis?.avgRating ?? null}
              sentimentPct={kpis?.sentimentPct ?? null}
              analysedCount={kpis?.analysedCount ?? 0}
              loading={isLoading}
            />

            <WeekOverWeekPanel weekOverWeek={kpis?.weekOverWeek} loading={isLoading} />

            <OfficialScoresPanel />

            <TrendCharts
              ratingTrend={analytics?.trends?.rating ?? []}
              sentimentTrend={analytics?.trends?.sentiment ?? []}
            />

            <section className="space-y-3">
              <h2 className="text-sm font-semibold" style={{ color: 'var(--vc-text-soft)' }}>
                Property snapshot
              </h2>
              <ComparisonCards rows={analytics?.comparison ?? []} />
            </section>

            <section className="space-y-3">
              <h2 className="text-sm font-semibold" style={{ color: 'var(--vc-text-soft)' }}>
                Aspect themes
              </h2>
              <AspectPanel
                aspectViews={
                  analytics?.aspectViews ?? {
                    chart: [],
                    mostPositive: [],
                    mostNegative: [],
                  }
                }
              />
            </section>

            {showDataTools ? (
              <>
                <SyncStatusPanel />
                <ImportPanel />
              </>
            ) : (
              <p className="text-sm text-[var(--text-muted)]">
                <Link href="/overview#sync" className="vc-link">
                  Data &amp; sync settings
                </Link>
              </p>
            )}
          </div>
        );
      }}
    </DashboardShell>
  );
}

export default function OverviewPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-[var(--text-muted)]">Loading overview…</div>}>
      <OverviewInner />
    </Suspense>
  );
}

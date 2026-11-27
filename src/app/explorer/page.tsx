'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import DashboardShell from '@/components/dashboard/DashboardShell';
import ReviewExplorer from '@/components/dashboard/ReviewExplorer';
import { useReviewsPage } from '@/hooks/useReviewsData';
import type { DashboardFilters, SortDir, SortKey } from '@/lib/types/reviews';

function ExplorerInner() {
  const params = useSearchParams();
  const focusReviewId = params.get('reviewId');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortKey>('date');
  const [dir, setDir] = useState<SortDir>('desc');

  return (
    <DashboardShell
      title="Review explorer"
      subtitle="Search and filter individual Booking.com reviews."
      showSearch
    >
      {({ filters }) => (
        <ExplorerBody
          filters={filters}
          focusReviewId={focusReviewId}
          page={page}
          setPage={setPage}
          sort={sort}
          dir={dir}
          onSortChange={(key, nextDir) => {
            setSort(key);
            setDir(nextDir);
            setPage(1);
          }}
        />
      )}
    </DashboardShell>
  );
}

function ExplorerBody({
  filters,
  focusReviewId,
  page,
  setPage,
  sort,
  dir,
  onSortChange,
}: {
  filters: DashboardFilters;
  focusReviewId: string | null;
  page: number;
  setPage: (n: number) => void;
  sort: SortKey;
  dir: SortDir;
  onSortChange: (key: SortKey, dir: SortDir) => void;
}) {
  useEffect(() => {
    setPage(1);
  }, [filters, setPage]);

  const { data, isLoading } = useReviewsPage({
    filters,
    page,
    pageSize: 10,
    sort,
    dir,
    reviewId: focusReviewId,
  });

  return (
    <ReviewExplorer
      reviews={data?.reviews ?? []}
      properties={data?.properties ?? []}
      focusReviewId={focusReviewId}
      focusReview={data?.focus ?? null}
      loading={isLoading}
      page={data?.pagination.page ?? page}
      pageSize={data?.pagination.pageSize ?? 10}
      total={data?.pagination.total ?? 0}
      totalPages={data?.pagination.totalPages ?? 1}
      sortKey={sort}
      sortDir={dir}
      onPageChange={setPage}
      onSortChange={onSortChange}
    />
  );
}

export default function ExplorerPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-[var(--text-muted)]">Loading explorer…</div>}>
      <ExplorerInner />
    </Suspense>
  );
}

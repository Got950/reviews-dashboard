'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import DashboardShell from '@/components/dashboard/DashboardShell';
import { useInsights } from '@/hooks/useReviewsData';
import type { AspectViewItem } from '@/lib/analytics/compute';
import type { DashboardFilters } from '@/lib/types/reviews';

function InsightsInner() {
  return (
    <DashboardShell
      title="Review insights"
      subtitle="Evidence-backed themes from the filtered reviews."
      showSearch={false}
    >
      {({ filters, isLoading }) => (
        <InsightsBody filters={filters} loading={isLoading} />
      )}
    </DashboardShell>
  );
}

type InsightItem = {
  id: string;
  title: string;
  body: string;
  kind: string;
  caveat: string | null;
  evidenceReviewIds: string[];
};

type InsightsResponse = {
  aiSummary?: string | null;
  items?: InsightItem[];
  aspectEvidence?: AspectViewItem[];
};

function InsightsBody({
  filters,
  loading,
}: {
  filters: DashboardFilters;
  loading: boolean;
}) {
  const { data, error, isFetching } = useInsights(filters, !loading);
  const payload = data as InsightsResponse | undefined;

  if (loading || (isFetching && !payload)) {
    return <div className="azzurro-card p-6 text-sm text-[var(--text-muted)]">Generating insights…</div>;
  }

  if (error) {
    return (
      <div className="azzurro-card p-6 text-sm text-[var(--negative)]">
        {error instanceof Error ? error.message : 'Insights error'}
      </div>
    );
  }

  const evidence = payload?.aspectEvidence ?? [];

  return (
    <div className="space-y-5">
      {payload?.aiSummary ? (
        <div className="azzurro-card p-4">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold">AI summary</h2>
            <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] text-[var(--accent)]">
              AI-generated
            </span>
          </div>
          <div className="mt-3 whitespace-pre-wrap text-sm leading-7 text-[var(--text-muted)]">
            {payload.aiSummary}
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {(payload?.items ?? []).map((item) => (
          <article key={item.id} className="azzurro-card p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{item.title}</h3>
              <span className="text-[11px] uppercase tracking-wide text-[var(--text-muted)]">{item.kind}</span>
            </div>
            <p className="mt-2 text-sm leading-6 text-[var(--text-muted)]">{item.body}</p>
            {item.caveat ? <p className="mt-2 text-xs text-[var(--warning)]">{item.caveat}</p> : null}
            {item.evidenceReviewIds.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {item.evidenceReviewIds.map((id, idx) => (
                  <Link
                    key={id}
                    href={`/explorer?reviewId=${encodeURIComponent(id)}`}
                    className="rounded-full border border-[var(--border)] px-2.5 py-1 text-xs text-[var(--accent)] hover:bg-white/5"
                  >
                    View review {idx + 1}
                  </Link>
                ))}
              </div>
            ) : null}
          </article>
        ))}
      </div>

      <div className="azzurro-card p-4">
        <h2 className="text-sm font-semibold">Aspect evidence</h2>
        <div className="mt-4 space-y-4">
          {evidence.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">No aspect mentions in scope.</p>
          ) : (
            evidence.map((a) => (
              <div key={a.aspect} className="border-t border-[var(--border)] pt-3 first:border-0 first:pt-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-medium">{a.label}</h3>
                  <span className="text-xs text-[var(--text-muted)]">
                    {a.mentionCount} reviews · {a.positive}+ / {a.neutral}~ / {a.negative}-
                  </span>
                </div>
                <ul className="mt-2 space-y-2">
                  {a.examples.map((ex) => (
                    <li key={ex.reviewId} className="text-sm text-[var(--text-muted)]">
                      “{ex.snippet}”{' '}
                      <Link
                        href={`/explorer?reviewId=${encodeURIComponent(ex.reviewId)}`}
                        className="text-[var(--accent)] hover:underline"
                      >
                        Open
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export default function InsightsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-[var(--text-muted)]">Loading insights…</div>}>
      <InsightsInner />
    </Suspense>
  );
}

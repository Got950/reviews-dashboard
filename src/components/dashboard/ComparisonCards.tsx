'use client';

import Link from 'next/link';
import type { PropertyComparisonRow } from '@/lib/analytics/compute';

export default function ComparisonCards({ rows }: { rows: PropertyComparisonRow[] }) {
  if (!rows.length) {
    return (
      <div className="azzurro-card p-6 text-sm text-[var(--text-muted)]">
        No property comparison data for the current filters.
      </div>
    );
  }

  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {rows.map((row) => (
        <article key={row.propertyId} className="azzurro-card p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: row.color }} />
              <h3 className="text-sm font-semibold">{row.shortName}</h3>
            </div>
            <Link href={`/explorer?propertyId=${encodeURIComponent(row.propertyId)}`} className="vc-link text-xs">
              Reviews
            </Link>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <Metric label="Reviews" value={String(row.reviewCount)} />
            <Metric
              label="Avg rating"
              value={row.avgRating != null ? String(row.avgRating) : '—'}
            />
          </div>

          {row.insufficientData ? (
            <p className="mt-3 rounded-lg border border-dashed border-[var(--border)] px-2 py-2 text-xs text-[var(--warning)]">
              Insufficient data for ranking (n &lt; 3). Volume is shown, but performance rank is withheld.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              <SentimentBar pct={row.sentimentPct} />
              <p className="text-xs text-[var(--text-muted)]">
                Strength: {row.topPositiveAspect ?? '—'} · Watch: {row.topNegativeAspect ?? '—'}
              </p>
            </div>
          )}

          <div className="mt-3 flex gap-2">
            <Link
              href={`/insights?propertyId=${encodeURIComponent(row.propertyId)}`}
              className="vc-btn vc-btn-secondary vc-btn-sm"
            >
              Insights
            </Link>
            <Link
              href={`/explorer?propertyId=${encodeURIComponent(row.propertyId)}`}
              className="vc-btn vc-btn-secondary vc-btn-sm"
            >
              Focus
            </Link>
          </div>
        </article>
      ))}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-[var(--text-muted)]">{label}</div>
      <div className="vc-num mt-0.5 text-lg font-semibold" style={{ color: 'var(--vc-text-3)' }}>
        {value}
      </div>
    </div>
  );
}

function SentimentBar({
  pct,
}: {
  pct: { positive: number; neutral: number; negative: number } | null;
}) {
  if (!pct) {
    return <p className="text-xs text-[var(--text-muted)]">No sentiment yet.</p>;
  }
  return (
    <div>
      <div className="flex h-2 overflow-hidden rounded-full bg-white/5">
        <div style={{ width: `${pct.positive}%` }} className="bg-[var(--positive)]" />
        <div style={{ width: `${pct.neutral}%` }} className="bg-[var(--neutral)]" />
        <div style={{ width: `${pct.negative}%` }} className="bg-[var(--negative)]" />
      </div>
      <div className="mt-1 text-[11px] text-[var(--text-muted)]">
        {pct.positive}% pos · {pct.neutral}% neu · {pct.negative}% neg
      </div>
    </div>
  );
}

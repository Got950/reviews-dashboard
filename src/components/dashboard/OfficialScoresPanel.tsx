'use client';

import { useQuery } from '@tanstack/react-query';
import type { OfficialScoreView } from '@/lib/booking-sync/types';

type ScoresResponse = {
  source: string;
  note: string;
  dataSource?: {
    mode: 'demo' | 'live';
    sourceLabel: string;
    partial: boolean;
    connectionStatus: string;
  };
  properties: OfficialScoreView[];
};

function formatScore(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return value.toFixed(1);
}

function formatTs(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

export default function OfficialScoresPanel() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['booking-official-scores'],
    queryFn: async () => {
      const res = await fetch('/api/booking-scores');
      if (!res.ok) throw new Error('Failed to load official scores');
      return res.json() as Promise<ScoresResponse>;
    },
    refetchInterval: 120_000,
  });

  const properties = data?.properties ?? [];
  const isDemo = data?.dataSource?.mode === 'demo';
  const withScores = properties.filter((p) => p.current);
  const collapseEmpty = !isLoading && !isError && withScores.length === 0;

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold" style={{ color: 'var(--vc-text-soft)' }}>
          Official Booking.com scores
        </h2>
        {!collapseEmpty ? (
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Guest Review API scores — separate from internally calculated averages.
          </p>
        ) : null}
      </div>

      {isLoading ? (
        <div className="azzurro-card p-4 text-sm text-[var(--text-muted)]">
          Loading official scores…
        </div>
      ) : isError ? (
        <div className="azzurro-card p-4 text-sm text-[var(--negative)]">
          Could not load official Booking.com scores.
        </div>
      ) : collapseEmpty ? (
        <div className="azzurro-card p-4 text-sm text-[var(--text-muted)]">
          {isDemo
            ? 'Official Booking.com scores appear after a successful LIVE synchronisation. Synthetic ratings are never used as substitutes.'
            : 'No genuine official scores yet. Missing properties stay empty — they are not filled with demo data.'}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {properties.map((row) => (
            <article key={row.propertyId} className="azzurro-card p-4">
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ background: row.color ?? '#6366f1' }}
                />
                <h3 className="text-sm font-semibold">
                  {row.shortName ?? row.propertyName}
                </h3>
              </div>
              <p className="mt-3 text-[11px] uppercase tracking-wide text-[var(--text-muted)]">
                Official overall score
              </p>
              <p className="mt-1 text-3xl font-semibold">
                {formatScore(row.current?.reviewScore)}
                <span className="ml-1 text-sm font-normal text-[var(--text-muted)]">/10</span>
              </p>
              {row.current ? (
                <>
                  <p className="mt-2 text-xs text-[var(--text-muted)]">
                    Reviews counted: {row.current.reviewCount ?? '—'}
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    Last updated: {formatTs(row.current.fetchedAt ?? row.lastScoreSyncAt)}
                  </p>
                </>
              ) : (
                <p className="mt-2 text-xs text-[var(--text-muted)]">
                  {!row.bookingPropertyId
                    ? 'Booking.com property ID not configured.'
                    : 'No score yet for this property.'}
                </p>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

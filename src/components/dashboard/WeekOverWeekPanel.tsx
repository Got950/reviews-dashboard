'use client';

import type { WeekOverWeekRating } from '@/lib/analytics/compute';

type Props = {
  weekOverWeek: WeekOverWeekRating | null | undefined;
  loading?: boolean;
};

function formatDelta(delta: number | null): string {
  if (delta == null) return '—';
  if (delta === 0) return '0.00';
  return `${delta > 0 ? '+' : ''}${delta.toFixed(2)}`;
}

function deltaTone(delta: number | null): string {
  if (delta == null || delta === 0) return 'var(--vc-text-soft)';
  return delta > 0 ? 'var(--positive)' : 'var(--negative)';
}

export default function WeekOverWeekPanel({ weekOverWeek, loading }: Props) {
  if (loading) {
    return (
      <div
        className="azzurro-card h-28 animate-pulse"
        style={{ background: 'var(--vc-skeleton)' }}
      />
    );
  }

  if (!weekOverWeek) {
    return null;
  }

  const { current, previous, delta, deltaPct } = weekOverWeek;

  return (
    <section className="azzurro-card p-4">
      <div className="azzurro-card-header !mb-2 !border-0 !pb-0">
        <h3 className="azzurro-card-title">Week-over-week rating</h3>
      </div>
      <p className="vc-helper mb-4">
        ISO weeks (Mon–Sun, UTC). Independent of the date filter so current vs previous week stays
        visible.
      </p>

      <div className="grid gap-3 sm:grid-cols-3">
        <Metric
          label="This week"
          value={current.avgRating != null ? String(current.avgRating) : '—'}
          hint={`${current.count} review${current.count === 1 ? '' : 's'} · ${current.weekStart} → ${current.weekEnd}`}
        />
        <Metric
          label="Previous week"
          value={previous.avgRating != null ? String(previous.avgRating) : '—'}
          hint={`${previous.count} review${previous.count === 1 ? '' : 's'} · ${previous.weekStart} → ${previous.weekEnd}`}
        />
        <div>
          <div className="text-[11px] uppercase tracking-wide text-[var(--text-muted)]">
            Change vs last week
          </div>
          <div className="vc-num mt-1 text-xl font-semibold" style={{ color: deltaTone(delta) }}>
            {formatDelta(delta)}
            {delta != null ? <span className="text-sm font-normal"> /10</span> : null}
          </div>
          <p className="vc-helper mt-2">
            {deltaPct != null
              ? `${deltaPct > 0 ? '+' : ''}${deltaPct}% vs previous average`
              : current.count === 0 && previous.count === 0
                ? 'No reviews in either week yet'
                : 'Need rated reviews in both weeks to compare'}
          </p>
        </div>
      </div>
    </section>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-[var(--text-muted)]">{label}</div>
      <div className="vc-num mt-1 text-xl font-semibold" style={{ color: 'var(--vc-text-3)' }}>
        {value}
        {value !== '—' ? <span className="text-sm font-normal"> /10</span> : null}
      </div>
      <p className="vc-helper mt-2">{hint}</p>
    </div>
  );
}

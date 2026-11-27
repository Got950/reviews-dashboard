'use client';

type Props = {
  totalReviews: number;
  avgRating: number | null;
  sentimentPct: { positive: number; neutral: number; negative: number } | null;
  analysedCount: number;
  loading?: boolean;
};

function Kpi({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="azzurro-card p-4">
      <div className="azzurro-card-header !mb-0 !border-0 !pb-0">
        <h3 className="azzurro-card-title">{label}</h3>
      </div>
      <div className="mt-3 vc-num text-xl font-semibold" style={{ color: 'var(--vc-text-3)' }}>
        {value}
      </div>
      {hint ? <p className="vc-helper mt-2">{hint}</p> : null}
    </div>
  );
}

export default function KpiGrid({ totalReviews, avgRating, sentimentPct, analysedCount, loading }: Props) {
  if (loading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" style={{ gap: 'var(--vc-gutter)' }}>
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="azzurro-card h-24 animate-pulse"
            style={{ background: 'var(--vc-skeleton)' }}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" style={{ gap: 'var(--vc-gutter)' }}>
      <Kpi label="Total reviews" value={String(totalReviews)} />
      <Kpi
        label="Avg. rating"
        value={avgRating != null ? `${avgRating}` : '—'}
        hint="/10 · review-weighted"
      />
      <Kpi
        label="Positive sentiment"
        value={sentimentPct ? `${sentimentPct.positive}%` : '—'}
        hint={
          sentimentPct
            ? `${sentimentPct.neutral}% neutral · ${sentimentPct.negative}% negative`
            : 'No analysed reviews'
        }
      />
      <Kpi
        label="Analysed"
        value={`${analysedCount}`}
        hint={
          analysedCount === totalReviews && totalReviews > 0
            ? 'All reviews classified'
            : 'With sentiment analysis'
        }
      />
    </div>
  );
}

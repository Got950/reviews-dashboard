'use client';

import Link from 'next/link';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AspectViewItem, AspectChartRow } from '@/lib/analytics/compute';
import { chartTheme } from '@/lib/ui/chartTheme';

export type AspectViews = {
  chart: AspectChartRow[];
  mostPositive: AspectViewItem[];
  mostNegative: AspectViewItem[];
};

/** Display-only — ranking/slicing comes from `/api/analytics` aspectViews. */
export default function AspectPanel({ aspectViews }: { aspectViews: AspectViews }) {
  const theme = chartTheme();
  const chart = aspectViews.chart ?? [];
  const positives = aspectViews.mostPositive ?? [];
  const negatives = aspectViews.mostNegative ?? [];

  return (
    <div className="grid gap-4 lg:grid-cols-2" style={{ gap: 'var(--vc-gutter)' }}>
      <div className="azzurro-card p-4">
        <div className="azzurro-card-header">
          <h3 className="azzurro-card-title">Aspect mentions</h3>
        </div>
        <p className="vc-helper -mt-2 mb-3">Mentions by theme</p>
        <div className="h-72">
          {chart.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm" style={{ color: 'var(--vc-text-2)' }}>
              No aspect mentions in this period.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart}>
                <CartesianGrid strokeDasharray="3 3" stroke={theme.grid} />
                <XAxis dataKey="name" stroke={theme.axis} tick={{ fontSize: 11 }} interval={0} angle={-20} textAnchor="end" height={60} />
                <YAxis allowDecimals={false} stroke={theme.axis} />
                <Tooltip contentStyle={theme.tooltip} />
                <Bar dataKey="positive" stackId="a" fill={theme.positive} />
                <Bar dataKey="neutral" stackId="a" fill={theme.neutral} />
                <Bar dataKey="negative" stackId="a" fill={theme.negative} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="space-y-4">
        <ThemeList title="Most positive aspects" items={positives} tone="positive" />
        <ThemeList title="Most negative aspects" items={negatives} tone="negative" />
      </div>
    </div>
  );
}

function ThemeList({
  title,
  items,
  tone,
}: {
  title: string;
  items: AspectViewItem[];
  tone: 'positive' | 'negative';
}) {
  return (
    <div className="azzurro-card p-4">
      <div className="azzurro-card-header">
        <h3 className="azzurro-card-title">{title}</h3>
      </div>
      {items.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--vc-text-2)' }}>
          No data.
        </p>
      ) : (
        <ul className="space-y-3">
          {items.map((a) => (
            <li
              key={a.aspect}
              className="pb-3 last:pb-0"
              style={{ borderBottom: '1px solid var(--vc-divider)' }}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium">{a.label}</span>
                <span className="text-xs" style={{ color: 'var(--vc-text-2)' }}>
                  {tone === 'positive' ? a.positive : a.negative} / {a.mentionCount} mentions
                </span>
              </div>
              {a.examples[0] ? (
                <p className="mt-1 text-xs" style={{ color: 'var(--vc-text-2)' }}>
                  “{a.examples[0].snippet}”{' '}
                  <Link
                    href={`/explorer?reviewId=${encodeURIComponent(a.examples[0].reviewId)}`}
                    className="vc-link"
                  >
                    View review
                  </Link>
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

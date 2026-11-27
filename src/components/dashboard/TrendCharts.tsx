'use client';

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { chartTheme } from '@/lib/ui/chartTheme';

type Props = {
  ratingTrend: { period: string; avg: number | null; count: number }[];
  sentimentTrend: { period: string; positive: number; neutral: number; negative: number; total: number }[];
};

export default function TrendCharts({ ratingTrend, sentimentTrend }: Props) {
  const emptyRating = ratingTrend.length === 0;
  const emptySentiment = sentimentTrend.length === 0;
  const theme = chartTheme();

  return (
    <div className="grid gap-4 lg:grid-cols-2" style={{ gap: 'var(--vc-gutter)' }}>
      <div className="azzurro-card p-4">
        <div className="azzurro-card-header">
          <h3 className="azzurro-card-title">Rating trend</h3>
        </div>
        <p className="vc-helper -mt-2 mb-3">Monthly average /10</p>
        <div className="h-64">
          {emptyRating ? (
            <EmptyState message="No rated reviews in this period." />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={ratingTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke={theme.grid} />
                <XAxis dataKey="period" stroke={theme.axis} tick={{ fontSize: 12 }} />
                <YAxis domain={[0, 10]} stroke={theme.axis} tick={{ fontSize: 12 }} />
                <Tooltip contentStyle={theme.tooltip} />
                <Line
                  type="monotone"
                  dataKey="avg"
                  name="Avg rating"
                  stroke={theme.brand}
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="azzurro-card p-4">
        <div className="azzurro-card-header">
          <h3 className="azzurro-card-title">Sentiment trend</h3>
        </div>
        <p className="vc-helper -mt-2 mb-3">Monthly sentiment counts</p>
        <div className="h-64">
          {emptySentiment ? (
            <EmptyState message="No analysed reviews in this period." />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sentimentTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke={theme.grid} />
                <XAxis dataKey="period" stroke={theme.axis} tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} stroke={theme.axis} tick={{ fontSize: 12 }} />
                <Tooltip contentStyle={theme.tooltip} />
                <Legend />
                <Bar dataKey="positive" stackId="s" fill={theme.positive} name="Positive" />
                <Bar dataKey="neutral" stackId="s" fill={theme.neutral} name="Neutral" />
                <Bar dataKey="negative" stackId="s" fill={theme.negative} name="Negative" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div
      className="flex h-full items-center justify-center border border-dashed text-sm"
      style={{ borderColor: 'var(--vc-border)', color: 'var(--vc-text-2)', borderRadius: 'var(--vc-radius-4)' }}
    >
      {message}
    </div>
  );
}

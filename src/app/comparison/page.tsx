'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import ComparisonCards from '@/components/dashboard/ComparisonCards';
import DashboardShell from '@/components/dashboard/DashboardShell';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { chartTheme } from '@/lib/ui/chartTheme';

function ComparisonInner() {
  return (
    <DashboardShell title="Property comparison" subtitle="Side-by-side metrics for all four properties." showSearch={false}>
      {({ analytics }) => {
        const rows = analytics?.comparison ?? [];
        const volumeData = analytics?.comparisonCharts?.volume ?? [];
        const theme = chartTheme();

        return (
          <div className="space-y-5">
            <ComparisonCards rows={rows} />

            <div className="grid gap-4 lg:grid-cols-2" style={{ gap: 'var(--vc-gutter)' }}>
              <div className="azzurro-card p-4">
                <div className="azzurro-card-header">
                  <h3 className="azzurro-card-title">Review volume</h3>
                </div>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={volumeData}>
                      <CartesianGrid strokeDasharray="3 3" stroke={theme.grid} />
                      <XAxis dataKey="name" stroke={theme.axis} tick={{ fontSize: 12 }} />
                      <YAxis allowDecimals={false} stroke={theme.axis} />
                      <Tooltip contentStyle={theme.tooltip} />
                      <Bar dataKey="reviews" name="Reviews" fill={theme.brand} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="azzurro-card p-4">
                <div className="azzurro-card-header">
                  <h3 className="azzurro-card-title">Average rating</h3>
                </div>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={volumeData}>
                      <CartesianGrid strokeDasharray="3 3" stroke={theme.grid} />
                      <XAxis dataKey="name" stroke={theme.axis} tick={{ fontSize: 12 }} />
                      <YAxis domain={[0, 10]} stroke={theme.axis} />
                      <Tooltip contentStyle={theme.tooltip} />
                      <Bar dataKey="avg" name="Avg rating" fill={theme.positive} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            <div className="azzurro-card overflow-hidden p-4">
              <div className="azzurro-card-header">
                <h3 className="azzurro-card-title">Aspect strengths & weaknesses</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="vc-table min-w-full">
                  <thead>
                    <tr>
                      <th>Property</th>
                      <th>Top positive</th>
                      <th>Top negative</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.propertyId}>
                        <td className="font-medium">{r.shortName}</td>
                        <td>
                          {r.insufficientData
                            ? 'Insufficient data'
                            : (r.topPositiveAspect ?? '—')}
                        </td>
                        <td>
                          {r.insufficientData
                            ? 'Insufficient data'
                            : (r.topNegativeAspect ?? '—')}
                        </td>
                        <td>
                          <Link
                            href={`/explorer?propertyId=${encodeURIComponent(r.propertyId)}`}
                            className="vc-link text-xs"
                          >
                            Open reviews
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      }}
    </DashboardShell>
  );
}

export default function ComparisonPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-[var(--text-muted)]">Loading comparison…</div>}>
      <ComparisonInner />
    </Suspense>
  );
}

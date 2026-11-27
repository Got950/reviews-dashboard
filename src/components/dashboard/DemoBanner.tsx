'use client';

import type { ConnectionStatus, DataSourceMode } from '@/lib/data/data-source';

export type DataSourceBannerProps = {
  mode?: DataSourceMode;
  isDemo?: boolean;
  sourceLabel?: string;
  connectionStatus?: ConnectionStatus;
  connectionLabel?: string;
  partial?: boolean;
  lastError?: string | null;
  coverage?: {
    propertyId: string;
    propertyName: string;
    hasGenuineReviews: boolean;
    hasOfficialScores: boolean;
  }[];
};

/**
 * Demo disclaimer, LIVE badge, partial-data warning, or connection error.
 * Never shows the DEMO disclaimer over preserved genuine LIVE data.
 */
export default function DemoBanner({
  mode,
  isDemo,
  sourceLabel,
  connectionStatus,
  connectionLabel,
  partial,
  lastError,
  coverage,
}: DataSourceBannerProps) {
  const resolvedMode: DataSourceMode =
    mode ?? (isDemo === false ? 'live' : 'demo');

  if (resolvedMode === 'demo') {
    return (
      <div className="demo-banner" role="status">
        <strong>{sourceLabel ?? 'DEMO — manually scraped'}</strong>
        <span>
          {' '}
          — Current data was scraped manually with custom code (`scraper_reviews.py`). Use
          the Booking.com Connectivity API for LIVE authorised data.
        </span>
      </div>
    );
  }

  const status = connectionStatus ?? 'connected';
  const isError = status === 'connection_error' || status === 'sync_delayed';
  const showPartial = partial || status === 'partial';

  const missing =
    coverage?.filter((c) => !c.hasGenuineReviews && !c.hasOfficialScores) ?? [];

  return (
    <div className="space-y-2">
      <div
        className={isError ? 'live-banner live-banner--error' : 'live-banner'}
        role="status"
      >
        <strong>{connectionLabel ?? sourceLabel ?? 'LIVE DATA'}</strong>
        <span>
          {' '}
          —{' '}
          {isError
            ? 'Previously retrieved genuine Booking.com data is still shown. Synthetic demo data has not replaced it.'
            : 'Showing genuine Booking.com reviews, scores, and analytics.'}
        </span>
        {lastError && isError ? (
          <span className="mt-1 block text-xs opacity-90">{lastError}</span>
        ) : null}
      </div>

      {showPartial && !isError ? (
        <div className="partial-banner" role="status">
          <strong>Partial synchronisation</strong>
          <span>
            {' '}
            — Not all properties have genuine data yet. Missing properties stay empty.
          </span>
          {missing.length > 0 ? (
            <span className="mt-1 block text-xs">
              Awaiting data: {missing.map((m) => m.propertyName).join(', ')}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

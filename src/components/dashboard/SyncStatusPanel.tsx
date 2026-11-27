'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getClientAccessHeaders, setClientAccessToken } from '@/lib/api/client-headers';
import type { SyncStatusSnapshot } from '@/lib/booking-sync/types';

function formatTs(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString();
}

function coverageLabel(row: {
  hasGenuineReviews: boolean;
  hasOfficialScores: boolean;
  lastSyncStatus: string | null;
}): string {
  if (row.hasGenuineReviews && row.hasOfficialScores) return 'Reviews + scores';
  if (row.hasGenuineReviews) return 'Reviews only';
  if (row.hasOfficialScores) return 'Scores only';
  if (row.lastSyncStatus === 'failed') return 'Sync failed';
  if (row.lastSyncStatus === 'skipped') return 'Not configured';
  return 'No genuine data';
}

export default function SyncStatusPanel() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsToken, setNeedsToken] = useState(false);
  const [accessToken, setAccessToken] = useState('');

  const { data, isLoading, isError } = useQuery({
    queryKey: ['booking-sync-status'],
    queryFn: async () => {
      const res = await fetch('/api/booking-sync/status');
      if (!res.ok) throw new Error('Failed to load sync status');
      return res.json() as Promise<SyncStatusSnapshot>;
    },
    refetchInterval: 60_000,
  });

  async function invalidateAll() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['booking-sync-status'] }),
      qc.invalidateQueries({ queryKey: ['data-source'] }),
      qc.invalidateQueries({ queryKey: ['reviews'] }),
      qc.invalidateQueries({ queryKey: ['analytics'] }),
      qc.invalidateQueries({ queryKey: ['insights'] }),
      qc.invalidateQueries({ queryKey: ['booking-official-scores'] }),
    ]);
  }

  async function triggerSync() {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      if (accessToken.trim()) setClientAccessToken(accessToken);
      const res = await fetch('/api/booking-sync/trigger', {
        method: 'POST',
        headers: getClientAccessHeaders(),
      });
      const json = await res.json();
      if (res.status === 401) {
        setNeedsToken(true);
        throw new Error(json.error || 'Access token required');
      }
      if (!res.ok) throw new Error(json.error || 'Sync trigger failed');
      const s = json.summary;
      setMessage(
        `Sync ${s.status}: imported ${s.reviewsImported}, updated ${s.reviewsUpdated}, duplicates ${s.reviewsDuplicates}.`
      );
      await invalidateAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sync trigger failed');
    } finally {
      setBusy(false);
    }
  }

  async function switchToDemo() {
    const confirmed = window.confirm(
      'Switch to DEMO mode? This replaces genuine LIVE data with the synthetic demonstration dataset.'
    );
    if (!confirmed) return;

    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      if (accessToken.trim()) setClientAccessToken(accessToken);
      const res = await fetch('/api/reviews/reset-demo', {
        method: 'POST',
        headers: getClientAccessHeaders(),
      });
      const json = await res.json();
      if (res.status === 401) {
        setNeedsToken(true);
        throw new Error(json.error || 'Access token required');
      }
      if (!res.ok) throw new Error(json.error || 'Failed to switch to demo mode');
      setMessage(`Switched to DEMO mode (${json.reviewCount} synthetic reviews).`);
      await invalidateAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to switch to demo mode');
    } finally {
      setBusy(false);
    }
  }

  const ds = data?.dataSource;
  const isLive = ds?.mode === 'live';
  const connectionBadge =
    ds?.connectionStatus === 'connection_error'
      ? 'CONNECTION ERROR'
      : ds?.connectionStatus === 'sync_delayed'
        ? 'SYNC DELAYED'
        : ds?.connectionStatus === 'partial'
          ? 'LIVE (partial)'
          : isLive
            ? 'LIVE DATA'
            : data?.enabled && data.providerLive
              ? 'Enabled'
              : 'Disabled';

  return (
    <div className="azzurro-card p-4" id="sync">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="azzurro-card-title">Booking.com synchronisation</h3>
          <p className="vc-helper mt-1">
            Collect genuine reviews and official scores for the four Azzurro properties.
          </p>
        </div>
        <span
          className="px-2 py-1 text-xs font-medium"
          style={{
            borderRadius: 'var(--vc-radius-4)',
            background:
              isLive && ds?.connectionStatus !== 'connection_error'
                ? 'color-mix(in srgb, var(--vc-success) 16%, transparent)'
                : ds?.connectionStatus === 'connection_error'
                  ? 'color-mix(in srgb, var(--vc-error) 16%, transparent)'
                  : 'var(--vc-bg-raised)',
            color:
              isLive && ds?.connectionStatus !== 'connection_error'
                ? 'var(--vc-success)'
                : ds?.connectionStatus === 'connection_error'
                  ? 'var(--vc-error)'
                  : 'var(--vc-text-2)',
          }}
        >
          {isLoading ? 'Loading…' : connectionBadge}
        </span>
      </div>

      {isError ? (
        <p className="mt-3 text-xs text-[var(--negative)]">Could not load sync status.</p>
      ) : (
        <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-[var(--text-muted)]">Data source</dt>
            <dd className="mt-0.5 font-medium">{ds?.sourceLabel ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-[var(--text-muted)]">Last successful sync</dt>
            <dd className="mt-0.5 font-medium">{formatTs(data?.lastSuccessfulSyncAt)}</dd>
          </div>
          {data?.enabled ? (
            <>
              <div>
                <dt className="text-[var(--text-muted)]">Next scheduled sync</dt>
                <dd className="mt-0.5 font-medium">{formatTs(data.nextScheduledSyncAt)}</dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Interval</dt>
                <dd className="mt-0.5 font-medium">{`${data.intervalMinutes} min`}</dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Reviews collected</dt>
                <dd className="mt-0.5 font-medium">{data.totals.collected}</dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Duplicates skipped</dt>
                <dd className="mt-0.5 font-medium">{data.totals.duplicatesSkipped}</dd>
              </div>
              {(data.totals.failedAttempts ?? 0) > 0 ? (
                <div>
                  <dt className="text-[var(--text-muted)]">Failed attempts</dt>
                  <dd className="mt-0.5 font-medium">{data.totals.failedAttempts}</dd>
                </div>
              ) : null}
            </>
          ) : null}
        </dl>
      )}

      {data?.lastError && data.lastRun?.status !== 'skipped' ? (
        <p className="mt-3 text-xs text-[var(--negative)]">{data.lastError}</p>
      ) : null}

      {data?.notes?.length ? (
        <ul className="mt-3 space-y-1 text-xs text-[var(--text-muted)]">
          {data.notes.map((note) => (
            <li key={note}>• {note}</li>
          ))}
        </ul>
      ) : null}

      {(ds?.coverage?.length || data?.properties?.length) ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-xs">
            <thead className="text-[var(--text-muted)]">
              <tr>
                <th className="pb-2 font-medium">Property</th>
                <th className="pb-2 font-medium">Last sync</th>
                <th className="pb-2 font-medium">Status</th>
                <th className="pb-2 font-medium">Coverage</th>
              </tr>
            </thead>
            <tbody>
              {(data?.properties ?? []).map((p) => {
                const cov = ds?.coverage?.find((c) => c.propertyId === p.id);
                return (
                  <tr key={p.id} className="border-t border-[var(--border)]">
                    <td className="py-2 pr-3">{p.name}</td>
                    <td className="py-2 pr-3">{formatTs(p.lastSyncAt)}</td>
                    <td className="py-2 pr-3">{p.lastSyncStatus || 'never'}</td>
                    <td className="py-2">
                      {cov
                        ? coverageLabel(cov)
                        : isLive
                          ? 'No genuine data'
                          : 'Demo corpus'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {needsToken ? (
        <label className="mt-4 block text-xs text-[var(--text-muted)]">
          Access token
          <input
            type="password"
            autoComplete="off"
            value={accessToken}
            onChange={(e) => setAccessToken(e.target.value)}
            className="azzurro-input mt-1"
            placeholder="Required for this environment"
          />
        </label>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy || data?.running}
          onClick={() => void triggerSync()}
          className="vc-btn vc-btn-primary"
        >
          {busy || data?.running ? 'Syncing…' : 'Run sync now'}
        </button>
        {isLive ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void switchToDemo()}
            className="vc-btn vc-btn-secondary"
          >
            Switch to demo mode
          </button>
        ) : null}
      </div>

      {message ? (
        <p className="mt-2 text-xs" style={{ color: 'var(--vc-success)' }}>
          {message}
        </p>
      ) : null}
      {error ? <p className="mt-2 text-xs text-[var(--negative)]">{error}</p> : null}
    </div>
  );
}

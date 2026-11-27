'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { getActiveProperties } from '@/data/properties';
import { getClientAccessHeaders, setClientAccessToken } from '@/lib/api/client-headers';
import { guessPropertyIdFromFilename } from '@/lib/data/import-parse';
import { useDataSourceMeta } from '@/hooks/useReviewsData';

type ParseError = { row: number; message: string };

function formatImportFailure(json: {
  error?: string;
  parseErrors?: ParseError[];
}): string {
  const base = json.error || 'Import failed';
  const details = (json.parseErrors ?? []).slice(0, 5);
  if (!details.length) return base;
  const lines = details.map((e) =>
    e.row > 0 ? `Row ${e.row}: ${e.message}` : e.message
  );
  const more =
    (json.parseErrors?.length ?? 0) > details.length
      ? ` (+${(json.parseErrors!.length - details.length)} more)`
      : '';
  return `${base} — ${lines.join('; ')}${more}`;
}

function formatByProperty(byProperty: Record<string, number> | undefined): string {
  if (!byProperty) return '';
  const props = getActiveProperties();
  const parts = Object.entries(byProperty).map(([id, n]) => {
    const name = props.find((p) => p.id === id)?.shortName ?? id;
    return `${name}: ${n}`;
  });
  return parts.length ? ` (${parts.join(', ')})` : '';
}

export default function ImportPanel() {
  const qc = useQueryClient();
  const { data: dataSource } = useDataSourceMeta();
  const isLive = dataSource?.mode === 'live';
  const properties = useMemo(() => getActiveProperties(), []);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsToken, setNeedsToken] = useState(false);
  const [accessToken, setAccessToken] = useState('');
  const [propertyId, setPropertyId] = useState(properties[0]?.id ?? '');

  async function invalidate() {
    await qc.invalidateQueries({ queryKey: ['reviews'] });
    await qc.invalidateQueries({ queryKey: ['analytics'] });
    await qc.invalidateQueries({ queryKey: ['insights'] });
    await qc.invalidateQueries({ queryKey: ['data-source'] });
    await qc.invalidateQueries({ queryKey: ['booking-sync-status'] });
    await qc.invalidateQueries({ queryKey: ['booking-official-scores'] });
  }

  function applyToken() {
    if (accessToken.trim()) setClientAccessToken(accessToken);
  }

  async function onFile(file: File | null) {
    if (!file) return;
    if (!propertyId) {
      setError('Select a hotel first so reviews are stored under the right property.');
      return;
    }

    const guessed = guessPropertyIdFromFilename(file.name);
    const targetProperty = guessed && guessed !== propertyId ? guessed : propertyId;
    if (guessed && guessed !== propertyId) {
      setPropertyId(guessed);
    }

    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      applyToken();
      const form = new FormData();
      form.set('file', file);
      form.set('propertyId', targetProperty);
      form.set('replaceProperty', 'true');
      form.set('replaceDemo', 'false');
      form.set('forceDemo', isLive ? 'false' : 'true');
      const res = await fetch('/api/reviews/import', {
        method: 'POST',
        headers: getClientAccessHeaders(),
        body: form,
      });
      const json = await res.json();
      if (res.status === 401) {
        setNeedsToken(true);
        throw new Error(json.error || 'Access token required');
      }
      if (!res.ok) throw new Error(formatImportFailure(json));
      const hotel =
        properties.find((p) => p.id === targetProperty)?.shortName ?? targetProperty;
      setMessage(
        `Updated ${hotel}: imported ${json.report.imported}, duplicates ${json.report.duplicates}, failed ${json.report.failed}.${formatByProperty(json.report.byProperty)} Other hotels unchanged.`
      );
      await invalidate();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  }

  async function resetDemo() {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      applyToken();
      const res = await fetch('/api/reviews/reset-demo', {
        method: 'POST',
        headers: getClientAccessHeaders(),
      });
      const json = await res.json();
      if (res.status === 401) {
        setNeedsToken(true);
        throw new Error(json.error || 'Access token required');
      }
      if (!res.ok) throw new Error(json.error || 'Reset failed');
      setMessage(`Reloaded demo corpus (${json.reviewCount} reviews).`);
      await invalidate();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Reset failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="azzurro-card p-4" id="import">
      <div className="azzurro-card-header">
        <h3 className="azzurro-card-title">Data import</h3>
      </div>
      <p className="vc-helper -mt-2 mb-3">
        Upload one hotel at a time. Reviews replace that hotel only — other properties stay
        segregated. Use structured CSV/JSON, or a page-card dump for the selected hotel.
      </p>

      <label className="mb-3 block text-xs text-[var(--text-muted)]">
        Hotel
        <select
          className="azzurro-input mt-1"
          value={propertyId}
          disabled={busy}
          onChange={(e) => setPropertyId(e.target.value)}
        >
          {properties.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <label className="vc-btn vc-btn-primary vc-btn-sm cursor-pointer">
          <input
            type="file"
            accept=".json,.csv,application/json,text/csv"
            className="hidden"
            disabled={busy || !propertyId}
            onChange={(e) => {
              const file = e.target.files?.[0] ?? null;
              e.target.value = '';
              void onFile(file);
            }}
          />
          {busy ? 'Working…' : 'Upload CSV / JSON'}
        </label>
        {!isLive ? (
          <button
            type="button"
            disabled={busy}
            onClick={resetDemo}
            className="vc-btn vc-btn-secondary vc-btn-sm"
          >
            Reload demo data
          </button>
        ) : null}
      </div>
      {needsToken ? (
        <label className="mt-3 block text-xs text-[var(--text-muted)]">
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
      {message ? <p className="mt-3 text-sm text-[var(--positive)]">{message}</p> : null}
      {error ? <p className="mt-3 text-sm text-[var(--negative)]">{error}</p> : null}
    </div>
  );
}

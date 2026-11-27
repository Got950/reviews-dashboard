import {
  getDataSourceState,
  sourceLabelFor,
} from '@/lib/data/data-source';
import {
  loadBookingSyncConfig,
  missingLiveCredentials,
} from '@/lib/booking-sync/config';
import { createBookingProvider } from '@/lib/booking-sync/provider';
import type { SyncStatusSnapshot } from '@/lib/booking-sync/types';
import {
  getLatestSuccessfulSyncAt,
  getLatestSyncRun,
  getSyncAggregateTotals,
  isSyncRunActive,
  listSyncProperties,
} from '@/lib/db/booking-sync';
import { query } from '@/lib/db/pool';

async function liveReviewCountsByProperty(): Promise<Map<string, number>> {
  const { rows } = await query<{ property_id: string; n: string }>(
    `SELECT property_id, COUNT(*)::text AS n
     FROM reviews
     WHERE is_demo = false
     GROUP BY property_id`
  );
  return new Map(rows.map((r) => [r.property_id, Number(r.n)]));
}

async function liveScorePresence(): Promise<Set<string>> {
  const { rows } = await query<{ property_id: string }>(
    `SELECT DISTINCT property_id FROM booking_property_scores`
  );
  return new Set(rows.map((r) => r.property_id));
}

export async function getBookingSyncStatus(): Promise<SyncStatusSnapshot> {
  const cfg = loadBookingSyncConfig();
  const provider = createBookingProvider(cfg);
  const [properties, lastRun, lastSuccessfulSyncAt, totals, running, dataSource, liveCounts, scoreProps] =
    await Promise.all([
      listSyncProperties(),
      getLatestSyncRun(),
      getLatestSuccessfulSyncAt(),
      getSyncAggregateTotals(),
      isSyncRunActive(),
      getDataSourceState(),
      liveReviewCountsByProperty(),
      liveScorePresence(),
    ]);

  const missing = missingLiveCredentials(cfg);
  const notes: string[] = [];

  if (!cfg.enabled || cfg.provider === 'disabled') {
    notes.push(
      'Live collection is off. Connect authorised Booking.com credentials to sync reviews and scores.'
    );
  } else if (missing.length) {
    notes.push('Some Booking.com credentials are missing for live collection.');
  }

  const withoutIds = properties.filter((p) => !p.bookingPropertyId);
  if (withoutIds.length) {
    notes.push(
      `${withoutIds.length} of 4 properties are missing a Booking.com property ID.`
    );
  }

  if (dataSource.mode === 'live') {
    if (dataSource.partial) {
      notes.push(
        'Not all properties have genuine reviews or scores yet. Missing properties stay empty.'
      );
    }
    if (
      dataSource.connectionStatus === 'connection_error' ||
      dataSource.connectionStatus === 'sync_delayed'
    ) {
      notes.push(
        'Previously retrieved genuine data is still shown. Use “Switch to demo mode” only if you want synthetic data.'
      );
    }
  }

  const coverage =
    dataSource.coverage.length > 0
      ? dataSource.coverage
      : properties.map((p) => ({
          propertyId: p.id,
          propertyName: p.name,
          hasGenuineReviews: (liveCounts.get(p.id) ?? 0) > 0,
          hasOfficialScores: scoreProps.has(p.id),
          lastSyncStatus: p.lastSyncStatus,
          lastSyncAt: p.lastSyncAt,
          lastSyncError: p.lastSyncError,
        }));

  const nextScheduled =
    cfg.enabled && lastRun?.nextScheduledAt
      ? lastRun.nextScheduledAt
      : cfg.enabled
        ? new Date(Date.now() + cfg.intervalMinutes * 60_000).toISOString()
        : null;

  return {
    enabled: cfg.enabled,
    provider: cfg.provider,
    providerLive: provider.isLiveEnabled(),
    intervalMinutes: cfg.intervalMinutes,
    lastSuccessfulSyncAt,
    nextScheduledSyncAt: nextScheduled,
    running,
    totals: {
      collected: totals.collected,
      duplicatesSkipped: totals.duplicatesSkipped,
      updated: totals.updated,
      failedAttempts: totals.failedAttempts,
    },
    lastError: dataSource.lastError ?? lastRun?.errorMessage ?? null,
    lastRun,
    properties,
    missingCredentials: missing,
    notes,
    dataSource: {
      mode: dataSource.mode,
      connectionStatus: dataSource.connectionStatus,
      sourceLabel: sourceLabelFor(dataSource),
      partial: dataSource.partial,
      lastError: dataSource.lastError,
      coverage,
    },
  };
}

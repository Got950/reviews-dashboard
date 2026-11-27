import {
  activateLiveDataSource,
  getDataSourceState,
  markLiveConnectionIssue,
  type PropertyDataCoverage,
} from '@/lib/data/data-source';
import {
  loadBookingSyncConfig,
  missingLiveCredentials,
} from '@/lib/booking-sync/config';
import { providerReviewToRecord } from '@/lib/booking-sync/normalize';
import { createBookingProvider } from '@/lib/booking-sync/provider';
import type {
  PropertySyncResult,
  SyncRunSummary,
  SyncTrigger,
} from '@/lib/booking-sync/types';
import { clearAiInsights } from '@/lib/db/insights';
import {
  beginSyncRun,
  finishSyncRun,
  getSyncCursor,
  listSyncProperties,
  markPropertySyncResult,
  saveSyncCursor,
  withSyncLock,
} from '@/lib/db/booking-sync';
import {
  markPropertyScoreSync,
  savePropertyScoreSnapshot,
} from '@/lib/db/booking-scores';
import { query } from '@/lib/db/pool';
import { computeStoreMeta, upsertSyncedReviews } from '@/lib/db/reviews';

function nextScheduleIso(intervalMinutes: number, from = new Date()): string {
  return new Date(from.getTime() + intervalMinutes * 60_000).toISOString();
}

async function syncOneProperty(
  property: Awaited<ReturnType<typeof listSyncProperties>>[number],
  provider: ReturnType<typeof createBookingProvider>,
  cfg: ReturnType<typeof loadBookingSyncConfig>,
  replaceDemo: boolean
): Promise<PropertySyncResult & { scoresSaved: boolean }> {
  const base: PropertySyncResult & { scoresSaved: boolean } = {
    propertyId: property.id,
    propertyName: property.name,
    bookingPropertyId: property.bookingPropertyId,
    status: 'skipped',
    fetched: 0,
    imported: 0,
    updated: 0,
    duplicates: 0,
    skipped: 0,
    failed: 0,
    error: null,
    scoresSaved: false,
  };

  if (!property.active) {
    base.error = 'Property is inactive';
    return base;
  }
  if (!property.bookingPropertyId) {
    base.error =
      'Booking.com property ID not configured (set via BOOKING_PROPERTY_MAP or properties.booking_property_id)';
    return base;
  }

  try {
    const cursor = await getSyncCursor(property.id);
    let nextPageUrl: string | null = null;
    let fromDate = cursor.fromDate;
    let pages = 0;
    const maxPages = 50;
    const collected = [];

    // First successful sync uses a wide from_date; later syncs are incremental.
    if (!fromDate) {
      fromDate = '2015-01-01';
    }

    do {
      pages += 1;
      const page = await provider.fetchReviewsPage({
        bookingPropertyId: property.bookingPropertyId,
        fromDate,
        nextPageUrl,
        limit: cfg.pageLimit,
      });
      base.fetched += page.reviews.length;
      for (const review of page.reviews) {
        const record = providerReviewToRecord(review, property.id);
        if (!record) {
          base.skipped += 1;
          continue;
        }
        collected.push(record);
      }
      nextPageUrl = page.nextPageUrl;
    } while (nextPageUrl && pages < maxPages);

    if (collected.length > 0) {
      const { report } = await upsertSyncedReviews(collected, { replaceDemo });
      base.imported = report.imported;
      base.updated = report.updated ?? 0;
      base.duplicates = report.duplicates;
      base.failed = report.failed;
      if (report.errors.length) {
        base.error = report.errors
          .slice(0, 3)
          .map((e) => e.message)
          .join('; ');
      }
    }

    // Advance incremental cursor to today after a successful pass.
    const today = new Date().toISOString().slice(0, 10);
    await saveSyncCursor(property.id, { fromDate: today, nextPageUrl: null });

    // Official overall scores — independent from review import failures.
    try {
      const scores = await provider.fetchPropertyScores(property.bookingPropertyId);
      const saved = await savePropertyScoreSnapshot(property.id, scores);
      base.scoresSaved =
        saved.inserted ||
        saved.snapshot != null ||
        (scores.reviewScore != null && Object.keys(scores.categories).length > 0);
      await markPropertyScoreSync(property.id, { status: 'success', error: null });
    } catch (scoreErr) {
      const scoreMessage =
        scoreErr instanceof Error ? scoreErr.message : 'Score sync failed';
      await markPropertyScoreSync(property.id, {
        status: 'failed',
        error: scoreMessage,
      });
      base.error = base.error
        ? `${base.error}; score: ${scoreMessage}`
        : `score: ${scoreMessage}`;
    }

    base.status = 'success';
    await markPropertySyncResult(property.id, { status: 'success', error: null });
    return base;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Property sync failed';
    base.status = 'failed';
    base.error = message;
    base.failed += 1;
    await markPropertySyncResult(property.id, { status: 'failed', error: message });

    // Still attempt score sync independently when review sync fails.
    if (property.bookingPropertyId) {
      try {
        const scores = await provider.fetchPropertyScores(property.bookingPropertyId);
        const saved = await savePropertyScoreSnapshot(property.id, scores);
        base.scoresSaved =
          saved.inserted ||
          saved.snapshot != null ||
          (scores.reviewScore != null && Object.keys(scores.categories).length > 0);
        await markPropertyScoreSync(property.id, { status: 'success', error: null });
      } catch (scoreErr) {
        const scoreMessage =
          scoreErr instanceof Error ? scoreErr.message : 'Score sync failed';
        await markPropertyScoreSync(property.id, {
          status: 'failed',
          error: scoreMessage,
        });
      }
    }
    return base;
  }
}

async function buildCoverage(
  propertyResults: Array<PropertySyncResult & { scoresSaved?: boolean }>
): Promise<PropertyDataCoverage[]> {
  const { rows } = await query<{ property_id: string; n: string }>(
    `SELECT property_id, COUNT(*)::text AS n
     FROM reviews WHERE is_demo = false
     GROUP BY property_id`
  );
  const liveCounts = new Map(rows.map((r) => [r.property_id, Number(r.n)]));

  const { rows: scoreRows } = await query<{ property_id: string }>(
    `SELECT DISTINCT property_id FROM booking_property_scores`
  );
  const scoreProps = new Set(scoreRows.map((r) => r.property_id));

  return propertyResults.map((r) => ({
    propertyId: r.propertyId,
    propertyName: r.propertyName,
    hasGenuineReviews: (liveCounts.get(r.propertyId) ?? 0) > 0,
    hasOfficialScores: scoreProps.has(r.propertyId) || Boolean(r.scoresSaved),
    lastSyncStatus: r.status,
    lastSyncAt: r.status === 'success' ? new Date().toISOString() : null,
    lastSyncError: r.error,
  }));
}

async function applyDataSourceAfterSync(input: {
  wasLive: boolean;
  propertyResults: Array<PropertySyncResult & { scoresSaved?: boolean }>;
  anySuccess: boolean;
  anyFailed: boolean;
  errorMessage: string | null;
}): Promise<void> {
  const coverage = await buildCoverage(input.propertyResults);
  const hasGenuine = coverage.some((c) => c.hasGenuineReviews || c.hasOfficialScores);

  if (!input.wasLive) {
    // Activate LIVE only after genuine data validation succeeds.
    if (input.anySuccess && hasGenuine) {
      await activateLiveDataSource({
        coverage,
        lastError: input.errorMessage,
      });
      return;
    }
    return;
  }

  // Already LIVE — never fall back to demo. Preserve genuine data.
  if (!input.anySuccess && input.anyFailed) {
    await markLiveConnectionIssue({
      status: 'connection_error',
      error: input.errorMessage,
      coverage,
    });
    return;
  }

  if (input.anyFailed && input.anySuccess) {
    await markLiveConnectionIssue({
      status: 'partial',
      error: input.errorMessage,
      coverage,
    });
    return;
  }

  if (input.anySuccess) {
    await markLiveConnectionIssue({
      status: coverage.some((c) => c.hasGenuineReviews || c.hasOfficialScores)
        ? coverage.every(
            (c) =>
              c.lastSyncStatus === 'skipped' ||
              c.hasGenuineReviews ||
              c.hasOfficialScores
          )
          ? 'connected'
          : 'partial'
        : 'partial',
      error: null,
      coverage,
    });
  }
}

async function runSyncUnlocked(trigger: SyncTrigger): Promise<SyncRunSummary> {
  const cfg = loadBookingSyncConfig();
  const provider = createBookingProvider(cfg);
  const nextScheduledAt = cfg.enabled
    ? nextScheduleIso(cfg.intervalMinutes)
    : null;

  if (!cfg.enabled) {
    const startedAt = new Date().toISOString();
    const id = await beginSyncRun({
      trigger,
      provider: cfg.provider,
      propertiesTargeted: 0,
      nextScheduledAt,
    });
    await finishSyncRun(id, {
      status: 'skipped',
      reviewsFetched: 0,
      reviewsImported: 0,
      reviewsUpdated: 0,
      reviewsDuplicates: 0,
      reviewsSkipped: 0,
      reviewsFailed: 0,
      errorMessage: 'BOOKING_SYNC_ENABLED is false',
      propertyResults: [],
      nextScheduledAt,
    });
    return {
      id,
      trigger,
      status: 'skipped',
      provider: cfg.provider,
      startedAt,
      finishedAt: new Date().toISOString(),
      nextScheduledAt,
      propertiesTargeted: 0,
      reviewsFetched: 0,
      reviewsImported: 0,
      reviewsUpdated: 0,
      reviewsDuplicates: 0,
      reviewsSkipped: 0,
      reviewsFailed: 0,
      errorMessage: 'BOOKING_SYNC_ENABLED is false',
      propertyResults: [],
    };
  }

  if (!provider.isLiveEnabled() || cfg.provider === 'disabled') {
    const missing = missingLiveCredentials(cfg);
    const startedAt = new Date().toISOString();
    const message =
      missing.length > 0
        ? `Live collection disabled — missing: ${missing.join(', ')}`
        : 'Live collection disabled — provider is not live-enabled';

    const prior = await getDataSourceState();
    if (prior.mode === 'live') {
      await markLiveConnectionIssue({
        status: 'connection_error',
        error: message,
      });
    }

    const id = await beginSyncRun({
      trigger,
      provider: cfg.provider,
      propertiesTargeted: 0,
      nextScheduledAt,
    });
    await finishSyncRun(id, {
      status: 'skipped',
      reviewsFetched: 0,
      reviewsImported: 0,
      reviewsUpdated: 0,
      reviewsDuplicates: 0,
      reviewsSkipped: 0,
      reviewsFailed: 0,
      errorMessage: message,
      propertyResults: [],
      nextScheduledAt,
    });
    return {
      id,
      trigger,
      status: 'skipped',
      provider: cfg.provider,
      startedAt,
      finishedAt: new Date().toISOString(),
      nextScheduledAt,
      propertiesTargeted: 0,
      reviewsFetched: 0,
      reviewsImported: 0,
      reviewsUpdated: 0,
      reviewsDuplicates: 0,
      reviewsSkipped: 0,
      reviewsFailed: 0,
      errorMessage: message,
      propertyResults: [],
    };
  }

  const dataSourceBefore = await getDataSourceState();
  const wasLive = dataSourceBefore.mode === 'live';

  // 1. Authenticate / verify Review API permissions before touching properties.
  try {
    await provider.verifyCredentials();
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Booking.com authentication failed';
    if (wasLive) {
      await markLiveConnectionIssue({
        status: 'connection_error',
        error: message,
      });
    }
    const startedAt = new Date().toISOString();
    const id = await beginSyncRun({
      trigger,
      provider: cfg.provider,
      propertiesTargeted: 0,
      nextScheduledAt,
    });
    await finishSyncRun(id, {
      status: 'failed',
      reviewsFetched: 0,
      reviewsImported: 0,
      reviewsUpdated: 0,
      reviewsDuplicates: 0,
      reviewsSkipped: 0,
      reviewsFailed: 1,
      errorMessage: message,
      propertyResults: [],
      nextScheduledAt,
    });
    return {
      id,
      trigger,
      status: 'failed',
      provider: cfg.provider,
      startedAt,
      finishedAt: new Date().toISOString(),
      nextScheduledAt,
      propertiesTargeted: 0,
      reviewsFetched: 0,
      reviewsImported: 0,
      reviewsUpdated: 0,
      reviewsDuplicates: 0,
      reviewsSkipped: 0,
      reviewsFailed: 1,
      errorMessage: message,
      propertyResults: [],
    };
  }

  const properties = await listSyncProperties();
  const startedAt = new Date().toISOString();
  const runId = await beginSyncRun({
    trigger,
    provider: cfg.provider,
    propertiesTargeted: properties.length,
    nextScheduledAt,
  });

  const metaBefore = await computeStoreMeta();
  let replaceDemo = metaBefore.isDemo && !wasLive;
  const propertyResults: Array<PropertySyncResult & { scoresSaved: boolean }> = [];
  let corpusChanged = false;

  try {
    for (const property of properties) {
      const result = await syncOneProperty(property, provider, cfg, replaceDemo);
      propertyResults.push(result);
      if (result.imported > 0 || result.updated > 0) {
        corpusChanged = true;
        // Only the first successful import against a demo corpus should replace.
        replaceDemo = false;
      }
    }

    const totals = propertyResults.reduce(
      (acc, r) => {
        acc.fetched += r.fetched;
        acc.imported += r.imported;
        acc.updated += r.updated;
        acc.duplicates += r.duplicates;
        acc.skipped += r.skipped;
        acc.failed += r.failed;
        return acc;
      },
      { fetched: 0, imported: 0, updated: 0, duplicates: 0, skipped: 0, failed: 0 }
    );

    if (corpusChanged) {
      await clearAiInsights();
    }

    const anyFailed = propertyResults.some((r) => r.status === 'failed');
    const anySuccess = propertyResults.some((r) => r.status === 'success');
    const status = anyFailed
      ? anySuccess
        ? 'partial'
        : 'failed'
      : 'success';

    const errorMessage = anyFailed
      ? propertyResults
          .filter((r) => r.error)
          .map((r) => `${r.propertyName}: ${r.error}`)
          .slice(0, 5)
          .join(' | ')
      : null;

    await applyDataSourceAfterSync({
      wasLive,
      propertyResults,
      anySuccess,
      anyFailed,
      errorMessage,
    });

    await finishSyncRun(runId, {
      status,
      reviewsFetched: totals.fetched,
      reviewsImported: totals.imported,
      reviewsUpdated: totals.updated,
      reviewsDuplicates: totals.duplicates,
      reviewsSkipped: totals.skipped,
      reviewsFailed: totals.failed,
      errorMessage,
      propertyResults,
      nextScheduledAt,
    });

    return {
      id: runId,
      trigger,
      status,
      provider: cfg.provider,
      startedAt,
      finishedAt: new Date().toISOString(),
      nextScheduledAt,
      propertiesTargeted: properties.length,
      reviewsFetched: totals.fetched,
      reviewsImported: totals.imported,
      reviewsUpdated: totals.updated,
      reviewsDuplicates: totals.duplicates,
      reviewsSkipped: totals.skipped,
      reviewsFailed: totals.failed,
      errorMessage,
      propertyResults,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Sync failed';
    if (wasLive) {
      await markLiveConnectionIssue({
        status: 'connection_error',
        error: message,
      });
    }
    await finishSyncRun(runId, {
      status: 'failed',
      reviewsFetched: 0,
      reviewsImported: 0,
      reviewsUpdated: 0,
      reviewsDuplicates: 0,
      reviewsSkipped: 0,
      reviewsFailed: 1,
      errorMessage: message,
      propertyResults,
      nextScheduledAt,
    });
    throw err;
  }
}

export type RunBookingSyncResult =
  | { ok: true; locked: true; summary: SyncRunSummary }
  | { ok: false; locked: false; error: string }
  | { ok: false; locked: true; error: string; summary?: SyncRunSummary };

/**
 * Run a full four-property sync under a PostgreSQL advisory lock.
 * Safe for both the background worker and the manual API trigger.
 */
export async function runBookingSync(
  trigger: SyncTrigger
): Promise<RunBookingSyncResult> {
  const locked = await withSyncLock(async () => runSyncUnlocked(trigger));
  if (!locked.acquired) {
    return {
      ok: false,
      locked: false,
      error: 'A synchronisation job is already running',
    };
  }
  return { ok: true, locked: true, summary: locked.result! };
}

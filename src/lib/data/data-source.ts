import type { PoolClient } from 'pg';
import { query } from '@/lib/db/pool';

export const DATA_SOURCE_META_KEY = 'data_source';

export type DataSourceMode = 'demo' | 'live';

/** Connection health while in LIVE mode (or none while DEMO). */
export type ConnectionStatus =
  | 'none'
  | 'connected'
  | 'partial'
  | 'connection_error'
  | 'sync_delayed';

export type PropertyDataCoverage = {
  propertyId: string;
  propertyName: string;
  hasGenuineReviews: boolean;
  hasOfficialScores: boolean;
  lastSyncStatus: string | null;
  lastSyncAt: string | null;
  lastSyncError: string | null;
};

export type DataSourceState = {
  mode: DataSourceMode;
  connectionStatus: ConnectionStatus;
  activatedAt: string | null;
  lastValidatedAt: string | null;
  lastError: string | null;
  coverage: PropertyDataCoverage[];
  partial: boolean;
};

export type StoreMeta = {
  isDemo: boolean;
  mode: DataSourceMode;
  sourceLabel: string;
  connectionStatus: ConnectionStatus;
  connectionLabel: string;
  partial: boolean;
  coverage: PropertyDataCoverage[];
  lastError: string | null;
  updatedAt: string;
};

const DEFAULT_STATE: DataSourceState = {
  mode: 'demo',
  connectionStatus: 'none',
  activatedAt: null,
  lastValidatedAt: null,
  lastError: null,
  coverage: [],
  partial: false,
};

type MetaRow = {
  value: DataSourceState | string;
  updated_at: string | Date;
};

function connectionLabel(status: ConnectionStatus, partial: boolean): string {
  switch (status) {
    case 'connected':
      return partial ? 'LIVE DATA (partial)' : 'LIVE DATA';
    case 'partial':
      return 'LIVE DATA (partial)';
    case 'connection_error':
      return 'CONNECTION ERROR';
    case 'sync_delayed':
      return 'SYNC DELAYED';
    case 'none':
    default:
      return 'DEMO — manually scraped';
  }
}

export function sourceLabelFor(state: DataSourceState): string {
  if (state.mode === 'demo') return 'DEMO — manually scraped';
  if (state.connectionStatus === 'connection_error') return 'LIVE DATA · CONNECTION ERROR';
  if (state.connectionStatus === 'sync_delayed') return 'LIVE DATA · SYNC DELAYED';
  if (state.partial || state.connectionStatus === 'partial') {
    return 'LIVE DATA (partial coverage)';
  }
  return 'LIVE DATA';
}

export function toStoreMeta(state: DataSourceState, updatedAt: string): StoreMeta {
  return {
    isDemo: state.mode === 'demo',
    mode: state.mode,
    sourceLabel: sourceLabelFor(state),
    connectionStatus: state.connectionStatus,
    connectionLabel: connectionLabel(state.connectionStatus, state.partial),
    partial: state.partial,
    coverage: state.coverage,
    lastError: state.lastError,
    updatedAt,
  };
}

function normalizeState(raw: unknown): DataSourceState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_STATE };
  }
  const obj = raw as Record<string, unknown>;
  const mode: DataSourceMode = obj.mode === 'live' ? 'live' : 'demo';
  const statusRaw = obj.connectionStatus;
  const allowed: ConnectionStatus[] = [
    'none',
    'connected',
    'partial',
    'connection_error',
    'sync_delayed',
  ];
  const connectionStatus =
    mode === 'demo'
      ? 'none'
      : allowed.includes(statusRaw as ConnectionStatus)
        ? (statusRaw as ConnectionStatus)
        : 'connected';

  return {
    mode,
    connectionStatus,
    activatedAt: typeof obj.activatedAt === 'string' ? obj.activatedAt : null,
    lastValidatedAt: typeof obj.lastValidatedAt === 'string' ? obj.lastValidatedAt : null,
    lastError: typeof obj.lastError === 'string' ? obj.lastError : null,
    coverage: Array.isArray(obj.coverage)
      ? (obj.coverage as PropertyDataCoverage[])
      : [],
    partial: Boolean(obj.partial),
  };
}

async function readMetaRow(): Promise<{ state: DataSourceState; updatedAt: string } | null> {
  const { rows } = await query<MetaRow>(
    `SELECT value, updated_at FROM app_meta WHERE key = $1`,
    [DATA_SOURCE_META_KEY]
  );
  if (!rows[0]) return null;
  const updatedAt =
    rows[0].updated_at instanceof Date
      ? rows[0].updated_at.toISOString()
      : new Date(rows[0].updated_at).toISOString();
  return { state: normalizeState(rows[0].value), updatedAt };
}

export async function getDataSourceState(): Promise<DataSourceState> {
  const row = await readMetaRow();
  return row?.state ?? { ...DEFAULT_STATE };
}

export async function persistDataSourceState(
  state: DataSourceState,
  client?: PoolClient
): Promise<DataSourceState> {
  const sql = `INSERT INTO app_meta (key, value, updated_at)
               VALUES ($1, $2::jsonb, now())
               ON CONFLICT (key) DO UPDATE SET
                 value = EXCLUDED.value,
                 updated_at = now()`;
  const params = [DATA_SOURCE_META_KEY, JSON.stringify(state)];
  if (client) await client.query(sql, params);
  else await query(sql, params);
  return state;
}

export async function setDemoDataSource(
  client?: PoolClient
): Promise<DataSourceState> {
  return persistDataSourceState(
    {
      mode: 'demo',
      connectionStatus: 'none',
      activatedAt: null,
      lastValidatedAt: null,
      lastError: null,
      coverage: [],
      partial: false,
    },
    client
  );
}

export type ActivateLiveInput = {
  coverage: PropertyDataCoverage[];
  lastError?: string | null;
};

/** Activate LIVE only after genuine data validation succeeded for ≥1 property. */
export function evaluateLiveActivation(coverage: PropertyDataCoverage[]): {
  ok: boolean;
  partial: boolean;
  connectionStatus: ConnectionStatus;
} {
  const withData = coverage.filter(
    (c) => c.hasGenuineReviews || c.hasOfficialScores
  );
  if (withData.length === 0) {
    return { ok: false, partial: false, connectionStatus: 'none' };
  }
  const configured = coverage.filter(
    (c) => c.lastSyncStatus === 'success' || c.lastSyncStatus === 'failed' || c.hasGenuineReviews
  );
  const allHaveData =
    coverage.length > 0 &&
    coverage.every(
      (c) =>
        c.lastSyncStatus === 'skipped' ||
        c.hasGenuineReviews ||
        c.hasOfficialScores
    );
  const anyFailed = coverage.some((c) => c.lastSyncStatus === 'failed');
  const partial = !allHaveData || anyFailed || withData.length < configured.length;

  return {
    ok: true,
    partial,
    connectionStatus: partial ? 'partial' : 'connected',
  };
}

export async function activateLiveDataSource(
  input: ActivateLiveInput,
  client?: PoolClient
): Promise<DataSourceState> {
  const evalResult = evaluateLiveActivation(input.coverage);
  if (!evalResult.ok) {
    throw new Error(
      'Cannot activate LIVE mode without genuine Booking.com reviews or scores for at least one property'
    );
  }

  const prev = await getDataSourceState();
  const now = new Date().toISOString();
  return persistDataSourceState(
    {
      mode: 'live',
      connectionStatus: evalResult.connectionStatus,
      activatedAt: prev.mode === 'live' && prev.activatedAt ? prev.activatedAt : now,
      lastValidatedAt: now,
      lastError: input.lastError ?? null,
      coverage: input.coverage,
      partial: evalResult.partial,
    },
    client
  );
}

/** Keep LIVE mode; mark connection/sync problems without falling back to demo. */
export async function markLiveConnectionIssue(input: {
  status: 'connection_error' | 'sync_delayed' | 'partial' | 'connected';
  error?: string | null;
  coverage?: PropertyDataCoverage[];
}): Promise<DataSourceState> {
  const prev = await getDataSourceState();
  if (prev.mode !== 'live') {
    return prev;
  }
  const coverage = input.coverage ?? prev.coverage;
  const partial =
    input.status === 'partial' ||
    coverage.some((c) => !c.hasGenuineReviews && c.lastSyncStatus !== 'skipped');

  return persistDataSourceState({
    ...prev,
    mode: 'live',
    connectionStatus: input.status,
    lastError: input.error ?? prev.lastError,
    coverage,
    partial: input.status === 'connected' ? false : partial || prev.partial,
    lastValidatedAt:
      input.status === 'connected' || input.status === 'partial'
        ? new Date().toISOString()
        : prev.lastValidatedAt,
  });
}

/**
 * Infer initial state from the review corpus when app_meta has no data_source row yet.
 * Never invents live mode without non-demo reviews.
 */
export async function bootstrapDataSourceFromCorpus(input: {
  totalReviews: number;
  demoCount: number;
  liveCount: number;
}): Promise<DataSourceState> {
  const existing = await readMetaRow();
  if (existing) return existing.state;

  if (input.liveCount > 0 && input.demoCount === 0) {
    const state: DataSourceState = {
      mode: 'live',
      connectionStatus: 'connected',
      activatedAt: new Date().toISOString(),
      lastValidatedAt: new Date().toISOString(),
      lastError: null,
      coverage: [],
      partial: false,
    };
    return persistDataSourceState(state);
  }

  return persistDataSourceState({ ...DEFAULT_STATE });
}

export function isLiveMode(state: DataSourceState): boolean {
  return state.mode === 'live';
}

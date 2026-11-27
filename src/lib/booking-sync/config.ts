import {
  ALLOWED_PROPERTY_IDS,
  type AllowedPropertyId,
  type BookingProviderName,
} from '@/lib/booking-sync/types';

export type BookingSyncEnvConfig = {
  enabled: boolean;
  intervalMinutes: number;
  provider: BookingProviderName;
  clientId: string | null;
  clientSecret: string | null;
  /** Optional pre-issued JWT override (server-only). Prefer client credentials. */
  apiKey: string | null;
  apiBaseUrl: string;
  authUrl: string;
  requestTimeoutMs: number;
  maxRetries: number;
  rateLimitMs: number;
  pageLimit: number;
  /** Optional map of internal property id → Booking.com hotel id (no invented values). */
  propertyIdOverrides: Partial<Record<AllowedPropertyId, string>>;
  propertyUrlOverrides: Partial<Record<AllowedPropertyId, string>>;
};

function parseBool(raw: string | undefined, fallback: boolean): boolean {
  if (raw == null || raw.trim() === '') return fallback;
  const v = raw.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(v)) return true;
  if (['0', 'false', 'no', 'off'].includes(v)) return false;
  return fallback;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.floor(n);
}

function parseProvider(raw: string | undefined): BookingProviderName {
  const v = (raw ?? 'disabled').trim().toLowerCase();
  if (v === 'connectivity') return 'connectivity';
  return 'disabled';
}

/**
 * Optional JSON map: {"azzurro-potts-point":{"bookingPropertyId":"123","bookingUrl":"https://..."}}
 * Only allowlisted property keys are accepted. Values must be supplied by Azzurro — never invented.
 */
function parsePropertyMap(raw: string | undefined): {
  ids: Partial<Record<AllowedPropertyId, string>>;
  urls: Partial<Record<AllowedPropertyId, string>>;
} {
  const ids: Partial<Record<AllowedPropertyId, string>> = {};
  const urls: Partial<Record<AllowedPropertyId, string>> = {};
  if (!raw?.trim()) return { ids, urls };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('BOOKING_PROPERTY_MAP must be valid JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('BOOKING_PROPERTY_MAP must be a JSON object');
  }

  const allow = new Set<string>(ALLOWED_PROPERTY_IDS);
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!allow.has(key)) {
      throw new Error(`BOOKING_PROPERTY_MAP contains non-allowlisted property: ${key}`);
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const row = value as Record<string, unknown>;
    const bookingId =
      typeof row.bookingPropertyId === 'string' ? row.bookingPropertyId.trim() : '';
    const bookingUrl = typeof row.bookingUrl === 'string' ? row.bookingUrl.trim() : '';
    if (bookingId) ids[key as AllowedPropertyId] = bookingId;
    if (bookingUrl) urls[key as AllowedPropertyId] = bookingUrl;
  }
  return { ids, urls };
}

export function loadBookingSyncConfig(
  env: NodeJS.ProcessEnv = process.env
): BookingSyncEnvConfig {
  const { ids, urls } = parsePropertyMap(env.BOOKING_PROPERTY_MAP);
  const provider = parseProvider(env.BOOKING_PROVIDER);

  return {
    enabled: parseBool(env.BOOKING_SYNC_ENABLED, false),
    intervalMinutes: parsePositiveInt(env.BOOKING_SYNC_INTERVAL_MINUTES, 360),
    provider,
    clientId: env.BOOKING_CLIENT_ID?.trim() || null,
    clientSecret: env.BOOKING_CLIENT_SECRET?.trim() || null,
    apiKey: env.BOOKING_API_KEY?.trim() || null,
    apiBaseUrl: (
      env.BOOKING_API_BASE_URL?.trim() ||
      'https://supply-xml.booking.com/review-api'
    ).replace(/\/$/, ''),
    authUrl:
      env.BOOKING_AUTH_URL?.trim() ||
      'https://connectivity-authentication.booking.com/token-based-authentication/exchange',
    requestTimeoutMs: parsePositiveInt(env.BOOKING_REQUEST_TIMEOUT_MS, 30_000),
    maxRetries: parsePositiveInt(env.BOOKING_MAX_RETRIES, 3),
    rateLimitMs: parsePositiveInt(env.BOOKING_RATE_LIMIT_MS, 500),
    pageLimit: Math.min(parsePositiveInt(env.BOOKING_PAGE_LIMIT, 10), 50),
    propertyIdOverrides: ids,
    propertyUrlOverrides: urls,
  };
}

export function missingLiveCredentials(cfg: BookingSyncEnvConfig): string[] {
  if (cfg.provider !== 'connectivity') {
    return ['BOOKING_PROVIDER must be "connectivity" for live collection'];
  }
  const missing: string[] = [];
  if (!cfg.apiKey) {
    if (!cfg.clientId) missing.push('BOOKING_CLIENT_ID');
    if (!cfg.clientSecret) missing.push('BOOKING_CLIENT_SECRET');
  }
  return missing;
}

export function isAllowedPropertyId(id: string): id is AllowedPropertyId {
  return (ALLOWED_PROPERTY_IDS as readonly string[]).includes(id);
}

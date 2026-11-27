import { afterEach, describe, expect, it } from 'vitest';
import {
  isAllowedPropertyId,
  loadBookingSyncConfig,
  missingLiveCredentials,
} from '@/lib/booking-sync/config';
import { ALLOWED_PROPERTY_IDS } from '@/lib/booking-sync/types';

describe('booking sync config', () => {
  const keys = [
    'BOOKING_SYNC_ENABLED',
    'BOOKING_SYNC_INTERVAL_MINUTES',
    'BOOKING_PROVIDER',
    'BOOKING_CLIENT_ID',
    'BOOKING_CLIENT_SECRET',
    'BOOKING_API_KEY',
    'BOOKING_PROPERTY_MAP',
  ];
  const prev: Record<string, string | undefined> = {};

  afterEach(() => {
    for (const key of keys) {
      if (prev[key] === undefined) delete process.env[key];
      else process.env[key] = prev[key];
      delete prev[key];
    }
  });

  function stash(env: Record<string, string | undefined>) {
    for (const [k, v] of Object.entries(env)) {
      prev[k] = process.env[k];
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }

  it('defaults to disabled provider and sync off', () => {
    stash({
      BOOKING_SYNC_ENABLED: undefined,
      BOOKING_PROVIDER: undefined,
      BOOKING_PROPERTY_MAP: undefined,
    });
    const cfg = loadBookingSyncConfig();
    expect(cfg.enabled).toBe(false);
    expect(cfg.provider).toBe('disabled');
    expect(cfg.intervalMinutes).toBe(360);
  });

  it('parses connectivity provider and credentials', () => {
    stash({
      BOOKING_SYNC_ENABLED: 'true',
      BOOKING_PROVIDER: 'connectivity',
      BOOKING_CLIENT_ID: 'cid',
      BOOKING_CLIENT_SECRET: 'csecret',
      BOOKING_SYNC_INTERVAL_MINUTES: '120',
    });
    const cfg = loadBookingSyncConfig();
    expect(cfg.enabled).toBe(true);
    expect(cfg.provider).toBe('connectivity');
    expect(cfg.intervalMinutes).toBe(120);
    expect(missingLiveCredentials(cfg)).toEqual([]);
  });

  it('rejects non-allowlisted property map keys', () => {
    stash({
      BOOKING_PROPERTY_MAP: JSON.stringify({
        'someone-else': { bookingPropertyId: '999' },
      }),
    });
    expect(() => loadBookingSyncConfig()).toThrow(/non-allowlisted/);
  });

  it('accepts allowlisted property map overrides only', () => {
    stash({
      BOOKING_PROPERTY_MAP: JSON.stringify({
        'azzurro-potts-point': {
          bookingPropertyId: '111',
          bookingUrl: 'https://example.booking.test/hotel',
        },
      }),
    });
    const cfg = loadBookingSyncConfig();
    expect(cfg.propertyIdOverrides['azzurro-potts-point']).toBe('111');
    expect(cfg.propertyUrlOverrides['azzurro-potts-point']).toBe(
      'https://example.booking.test/hotel'
    );
  });

  it('restricts collection to exactly four properties', () => {
    expect(ALLOWED_PROPERTY_IDS).toHaveLength(4);
    expect(isAllowedPropertyId('azzurro-potts-point')).toBe(true);
    expect(isAllowedPropertyId('other-hotel')).toBe(false);
  });

  it('reports missing connectivity credentials', () => {
    stash({
      BOOKING_PROVIDER: 'connectivity',
      BOOKING_CLIENT_ID: undefined,
      BOOKING_CLIENT_SECRET: undefined,
      BOOKING_API_KEY: undefined,
    });
    const missing = missingLiveCredentials(loadBookingSyncConfig());
    expect(missing).toContain('BOOKING_CLIENT_ID');
    expect(missing).toContain('BOOKING_CLIENT_SECRET');
  });
});

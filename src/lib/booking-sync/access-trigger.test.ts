import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { requireAppAccess } from '@/lib/api/access';

describe('manual sync access protection', () => {
  const prev = process.env.APP_ACCESS_TOKEN;

  beforeEach(() => {
    delete process.env.APP_ACCESS_TOKEN;
  });

  afterEach(() => {
    if (prev === undefined) delete process.env.APP_ACCESS_TOKEN;
    else process.env.APP_ACCESS_TOKEN = prev;
  });

  it('allows trigger when APP_ACCESS_TOKEN is unset (local trusted)', () => {
    const req = new Request('http://localhost/api/booking-sync/trigger', {
      method: 'POST',
    });
    expect(requireAppAccess(req)).toBeNull();
  });

  it('rejects trigger without token when configured', () => {
    process.env.APP_ACCESS_TOKEN = 'sync-secret';
    const req = new Request('http://localhost/api/booking-sync/trigger', {
      method: 'POST',
    });
    expect(requireAppAccess(req)?.status).toBe(401);
  });

  it('accepts matching access token for manual trigger', () => {
    process.env.APP_ACCESS_TOKEN = 'sync-secret';
    const req = new Request('http://localhost/api/booking-sync/trigger', {
      method: 'POST',
      headers: { 'x-app-access-token': 'sync-secret' },
    });
    expect(requireAppAccess(req)).toBeNull();
  });
});

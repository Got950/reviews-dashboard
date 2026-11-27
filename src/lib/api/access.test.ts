import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { requireAppAccess } from './access';

describe('requireAppAccess', () => {
  const prev = process.env.APP_ACCESS_TOKEN;

  beforeEach(() => {
    delete process.env.APP_ACCESS_TOKEN;
  });

  afterEach(() => {
    if (prev === undefined) delete process.env.APP_ACCESS_TOKEN;
    else process.env.APP_ACCESS_TOKEN = prev;
  });

  it('allows requests when token is unset', () => {
    const req = new Request('http://localhost/api/reviews/reset-demo', { method: 'POST' });
    expect(requireAppAccess(req)).toBeNull();
  });

  it('rejects missing token when configured', () => {
    process.env.APP_ACCESS_TOKEN = 'secret';
    const req = new Request('http://localhost/api/reviews/reset-demo', { method: 'POST' });
    const res = requireAppAccess(req);
    expect(res?.status).toBe(401);
  });

  it('accepts matching x-app-access-token', () => {
    process.env.APP_ACCESS_TOKEN = 'secret';
    const req = new Request('http://localhost/api/reviews/reset-demo', {
      method: 'POST',
      headers: { 'x-app-access-token': 'secret' },
    });
    expect(requireAppAccess(req)).toBeNull();
  });
});

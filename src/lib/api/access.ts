import { NextResponse } from 'next/server';

/**
 * Proportionate mutation gate for an internal analytics dashboard.
 * When APP_ACCESS_TOKEN is set, mutating routes require header:
 *   x-app-access-token: <token>
 * When unset (local trusted dev), mutations are allowed.
 */
export function requireAppAccess(req: Request): NextResponse | null {
  const expected = process.env.APP_ACCESS_TOKEN?.trim();
  if (!expected) return null;

  const provided =
    req.headers.get('x-app-access-token')?.trim() ||
    req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ||
    '';

  if (!provided || provided !== expected) {
    return NextResponse.json(
      { error: 'Unauthorised. Provide a valid x-app-access-token header.' },
      { status: 401 }
    );
  }
  return null;
}

/** Simple in-process rate limiter for expensive endpoints. */
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number
): NextResponse | null {
  const now = Date.now();
  const entry = buckets.get(key);
  if (!entry || entry.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return null;
  }
  entry.count += 1;
  if (entry.count > limit) {
    return NextResponse.json(
      { error: 'Too many requests. Please retry shortly.' },
      { status: 429 }
    );
  }
  return null;
}

export function clientKey(req: Request, suffix: string): string {
  const fwd = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return `${fwd || 'local'}:${suffix}`;
}

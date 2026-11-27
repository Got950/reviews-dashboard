import { NextResponse } from 'next/server';

export function jsonError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

export function handleRouteError(e: unknown, fallback: string): NextResponse {
  const msg = e instanceof Error ? e.message : fallback;
  // Never leak stack traces to clients.
  if (process.env.NODE_ENV !== 'production') {
    console.error(fallback, e);
  } else {
    console.error(fallback, msg);
  }
  return jsonError(fallback, 500);
}

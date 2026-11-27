import { existsSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { weekOverWeekRating } from '@/lib/analytics/compute';

const root = join(process.cwd(), 'src', 'app', 'api');

/** Frontend → API contracts the live UI depends on. */
const REQUIRED_ROUTES = [
  'analytics/route.ts',
  'data-source/route.ts',
  'reviews/route.ts',
  'reviews/import/route.ts',
  'reviews/reset-demo/route.ts',
  'reviews/[id]/reply/route.ts',
  'insights/generate/route.ts',
  'booking-scores/route.ts',
  'booking-sync/status/route.ts',
  'booking-sync/trigger/route.ts',
] as const;

const RETIRED_ROUTES = [
  'reviews/google/route.ts',
  'reviews/google/all/route.ts',
  'reviews/hostaway/route.ts',
  'reviews/approvals/route.ts',
  'reviews/approved/route.ts',
  'insights/summary/route.ts',
  'insights/issues/route.ts',
] as const;

describe('API route wiring', () => {
  it('keeps every live dashboard endpoint on disk', () => {
    for (const rel of REQUIRED_ROUTES) {
      expect(existsSync(join(root, rel)), `missing ${rel}`).toBe(true);
    }
  });

  it('does not resurrect retired Hostaway/Google/approval routes', () => {
    for (const rel of RETIRED_ROUTES) {
      expect(existsSync(join(root, rel)), `unexpected ${rel}`).toBe(false);
    }
  });

  it('week-over-week payload shape matches Overview panel expectations', () => {
    const wow = weekOverWeekRating([]);
    expect(wow).toEqual(
      expect.objectContaining({
        current: expect.objectContaining({
          weekStart: expect.any(String),
          weekEnd: expect.any(String),
          avgRating: null,
          count: 0,
        }),
        previous: expect.objectContaining({
          weekStart: expect.any(String),
          weekEnd: expect.any(String),
          avgRating: null,
          count: 0,
        }),
        delta: null,
        deltaPct: null,
      })
    );
  });
});

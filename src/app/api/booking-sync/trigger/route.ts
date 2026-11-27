import { clientKey, rateLimit, requireAppAccess } from '@/lib/api/access';
import { handleRouteError } from '@/lib/api/errors';
import { runBookingSync } from '@/lib/booking-sync/sync';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const denied = requireAppAccess(req);
    if (denied) return denied;

    const limited = rateLimit(clientKey(req, 'booking-sync'), 5, 60_000);
    if (limited) return limited;

    const result = await runBookingSync('manual');
    if (!result.ok) {
      return Response.json(
        {
          error: result.error,
          locked: result.locked,
          summary: 'summary' in result ? (result.summary ?? null) : null,
        },
        { status: result.locked === false ? 409 : 400 }
      );
    }

    return Response.json({ ok: true, summary: result.summary });
  } catch (e: unknown) {
    return handleRouteError(e, 'Booking sync failed');
  }
}

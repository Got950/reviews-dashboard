import { clientKey, rateLimit, requireAppAccess } from '@/lib/api/access';
import { handleRouteError } from '@/lib/api/errors';
import { resetToDemo } from '@/lib/data/store';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const denied = requireAppAccess(req);
    if (denied) return denied;

    const limited = rateLimit(clientKey(req, 'reset-demo'), 10, 60_000);
    if (limited) return limited;

    const { meta, reviewCount } = await resetToDemo();
    return Response.json({
      ok: true,
      meta,
      reviewCount,
    });
  } catch (e: unknown) {
    return handleRouteError(e, 'Reset failed');
  }
}

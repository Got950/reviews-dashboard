import { handleRouteError } from '@/lib/api/errors';
import { getBookingSyncStatus } from '@/lib/booking-sync/status';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const status = await getBookingSyncStatus();
    return Response.json(status);
  } catch (e: unknown) {
    return handleRouteError(e, 'Failed to load booking sync status');
  }
}

import { handleRouteError } from '@/lib/api/errors';
import { computeStoreMeta } from '@/lib/db/reviews';
import { ensureSeeded } from '@/lib/data/store';

export const runtime = 'nodejs';

/** Lightweight persisted data-source mode for chrome / nav badges. */
export async function GET() {
  try {
    await ensureSeeded();
    const meta = await computeStoreMeta();
    return Response.json({ meta });
  } catch (e: unknown) {
    return handleRouteError(e, 'Failed to load data-source status');
  }
}

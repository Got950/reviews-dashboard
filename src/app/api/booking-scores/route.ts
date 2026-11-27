import { handleRouteError } from '@/lib/api/errors';
import { getDataSourceState, sourceLabelFor } from '@/lib/data/data-source';
import { getOfficialScoresView } from '@/lib/db/booking-scores';

export const runtime = 'nodejs';

/** Official Booking.com aggregated scores for the four allowlisted properties. */
export async function GET() {
  try {
    const [scores, dataSource] = await Promise.all([
      getOfficialScoresView(),
      getDataSourceState(),
    ]);

    // DEMO mode never surfaces live score snapshots (and reset clears them).
    const properties =
      dataSource.mode === 'demo'
        ? scores.map((s) => ({
            ...s,
            current: null,
            history: [],
          }))
        : scores;

    return Response.json({
      source:
        dataSource.mode === 'demo'
          ? 'DEMO — manually scraped; official scores unavailable until LIVE API sync'
          : 'Booking.com Guest Review API (official aggregated scores)',
      note:
        dataSource.mode === 'demo'
          ? 'Official Booking.com scores appear after a successful LIVE synchronisation. Synthetic ratings are never used as substitutes.'
          : 'Distinct from internally calculated average ratings and sentiment metrics. Missing properties are not filled with demo data.',
      dataSource: {
        mode: dataSource.mode,
        sourceLabel: sourceLabelFor(dataSource),
        partial: dataSource.partial,
        connectionStatus: dataSource.connectionStatus,
      },
      properties,
    });
  } catch (e: unknown) {
    return handleRouteError(e, 'Failed to load official Booking.com scores');
  }
}

import { getReviewById, queryReviewsPage } from '@/lib/data/store';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import { filtersFromUnknown, parseReviewListQuery } from '@/lib/validation/filters';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const parsed = parseReviewListQuery(url.searchParams);
    if (!parsed.ok) {
      return jsonError(parsed.error, 400);
    }

    const q = parsed.data;
    const filters = filtersFromUnknown(q);

    const page = await queryReviewsPage({
      filters,
      page: q.page,
      pageSize: q.pageSize,
      sort: q.sort,
      dir: q.dir,
    });

    let focus = null;
    if (q.reviewId) {
      focus = await getReviewById(q.reviewId);
    }

    return Response.json({
      reviews: page.reviews,
      properties: page.properties,
      meta: page.meta,
      pagination: {
        page: page.page,
        pageSize: page.pageSize,
        total: page.total,
        totalPages: page.totalPages,
      },
      filters,
      sort: { key: q.sort, dir: q.dir },
      focus,
    });
  } catch (e: unknown) {
    return handleRouteError(e, 'Failed to load reviews');
  }
}

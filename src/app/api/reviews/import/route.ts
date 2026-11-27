import { clientKey, rateLimit, requireAppAccess } from '@/lib/api/access';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import { PROPERTY_BY_ID } from '@/data/properties';
import {
  guessPropertyIdFromFilename,
  parseCsv,
  parseJsonPayload,
  type ParseOptions,
} from '@/lib/data/import-parse';
import { importReviews } from '@/lib/data/store';

export const runtime = 'nodejs';

const MAX_BYTES = 25 * 1024 * 1024; // 25MB — page-card dumps can be large

function isAllowedImportName(name: string): boolean {
  const n = name.toLowerCase();
  return n.endsWith('.csv') || n.endsWith('.json');
}

function resolvePropertyId(raw: string | null | undefined, fileName?: string): string | null {
  const direct = raw?.trim();
  if (direct && PROPERTY_BY_ID[direct]) return direct;
  if (fileName) return guessPropertyIdFromFilename(fileName);
  return null;
}

function byPropertyCounts(reviews: { propertyId: string }[]) {
  const counts: Record<string, number> = {};
  for (const r of reviews) {
    counts[r.propertyId] = (counts[r.propertyId] ?? 0) + 1;
  }
  return counts;
}

export async function POST(req: Request) {
  try {
    const denied = requireAppAccess(req);
    if (denied) return denied;

    const limited = rateLimit(clientKey(req, 'import'), 20, 60_000);
    if (limited) return limited;

    const contentType = req.headers.get('content-type') ?? '';

    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      const file = form.get('file');
      const replaceDemo = String(form.get('replaceDemo') ?? 'false') === 'true';
      const replaceProperty = String(form.get('replaceProperty') ?? 'true') === 'true';
      const forceDemo = String(form.get('forceDemo') ?? 'true') === 'true';
      const propertyId = resolvePropertyId(
        String(form.get('propertyId') ?? ''),
        file instanceof File ? file.name : undefined
      );

      if (!(file instanceof File)) {
        return jsonError('file is required', 400);
      }
      if (file.size > MAX_BYTES) {
        return jsonError('File exceeds 25MB limit', 400);
      }
      if (!isAllowedImportName(file.name)) {
        return jsonError('Only .csv or .json files are accepted', 400);
      }

      const name = file.name.toLowerCase();
      const text = await file.text();
      const parseOpts: ParseOptions = {
        defaultPropertyId: propertyId ?? undefined,
        forceDemo,
      };

      let parsed;
      try {
        parsed = name.endsWith('.csv')
          ? parseCsv(text, parseOpts)
          : parseJsonPayload(JSON.parse(text), parseOpts);
      } catch {
        return jsonError('Invalid file contents', 400);
      }

      if (parsed.format === 'page-cards' && !propertyId) {
        return Response.json(
          {
            error: 'Select a hotel before uploading a page-card dump',
            parseErrors: parsed.errors,
          },
          { status: 400 }
        );
      }

      if (parsed.errors.length && parsed.reviews.length === 0) {
        return Response.json(
          { error: 'No valid rows', parseErrors: parsed.errors },
          { status: 400 }
        );
      }

      const replacePropertyIds =
        replaceProperty && !replaceDemo
          ? [...new Set(parsed.reviews.map((r) => r.propertyId))]
          : undefined;

      const { report, meta } = await importReviews(parsed.reviews, {
        replaceDemo,
        replacePropertyIds,
      });

      return Response.json({
        report: {
          ...report,
          failed: report.failed + parsed.errors.length,
          errors: [...report.errors, ...parsed.errors],
          byProperty: byPropertyCounts(parsed.reviews),
          format: parsed.format,
          replacedProperties: replacePropertyIds ?? (replaceDemo ? ['*'] : []),
        },
        meta,
      });
    }

    const body = await req.json().catch(() => null);
    if (!body) return jsonError('Invalid JSON body', 400);
    const replaceDemo = body.replaceDemo === true;
    const replaceProperty = body.replaceProperty !== false;
    const forceDemo = body.forceDemo !== false;
    const propertyId = resolvePropertyId(body.propertyId);
    const parseOpts: ParseOptions = {
      defaultPropertyId: propertyId ?? undefined,
      forceDemo,
    };
    const parsed = parseJsonPayload(body.reviews ? body : body, parseOpts);
    if (parsed.errors.length && parsed.reviews.length === 0) {
      return Response.json(
        { error: 'No valid rows', parseErrors: parsed.errors },
        { status: 400 }
      );
    }
    const replacePropertyIds =
      replaceProperty && !replaceDemo
        ? [...new Set(parsed.reviews.map((r) => r.propertyId))]
        : undefined;
    const { report, meta } = await importReviews(parsed.reviews, {
      replaceDemo,
      replacePropertyIds,
    });
    return Response.json({
      report: {
        ...report,
        failed: report.failed + parsed.errors.length,
        errors: [...report.errors, ...parsed.errors],
        byProperty: byPropertyCounts(parsed.reviews),
        format: parsed.format,
        replacedProperties: replacePropertyIds ?? (replaceDemo ? ['*'] : []),
      },
      meta,
    });
  } catch (e: unknown) {
    return handleRouteError(e, 'Import failed');
  }
}

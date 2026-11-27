import { z } from 'zod';
import { PROPERTY_BY_ID, PROPERTY_BY_SLUG, getActiveProperties } from '@/data/properties';
import type { ReviewRecord } from '@/lib/types/reviews';

const reviewSchema = z.object({
  id: z.string().min(1).optional(),
  propertyId: z.string().optional(),
  propertySlug: z.string().optional(),
  propertyName: z.string().optional(),
  hotelName: z.string().optional(),
  source: z.enum(['Booking.com', 'demo']).optional(),
  sourceReviewId: z.string().nullable().optional(),
  sourceUrl: z.string().nullable().optional(),
  reviewDate: z.string().optional(),
  submittedAt: z.string().optional(),
  text: z.string().optional(),
  title: z.string().nullable().optional(),
  positiveText: z.string().nullable().optional(),
  negativeText: z.string().nullable().optional(),
  language: z.string().nullable().optional(),
  rating: z.number().nullable().optional(),
  ratingScaleMax: z.number().optional(),
  reviewerName: z.string().nullable().optional(),
  isDemo: z.boolean().optional(),
});

export type ParseOptions = {
  /** Used when a row has no property mapping, and for page-card dumps. */
  defaultPropertyId?: string;
  /** Force isDemo on every produced review (offline corpus uploads). */
  forceDemo?: boolean;
};

export type ParseResult = {
  reviews: ReviewRecord[];
  errors: { row: number; message: string }[];
  format: 'structured' | 'page-cards';
};

const MONTHS: Record<string, number> = {
  january: 0,
  february: 1,
  march: 2,
  april: 3,
  may: 4,
  june: 5,
  july: 6,
  august: 7,
  september: 8,
  october: 9,
  november: 10,
  december: 11,
};

/** Extra name fragments → property id (for hotel page titles / filenames). */
const PROPERTY_ALIASES: { match: RegExp; id: string }[] = [
  { match: /potts\s*point|kings\s*cross/i, id: 'azzurro-potts-point' },
  { match: /central\s*sydney|azzurro\s*central/i, id: 'azzurro-central-sydney' },
  { match: /darling\s*harbour/i, id: 'azzurro-darling-harbour' },
  { match: /olympic|paddington/i, id: 'azzurro-olympic-paddington' },
];

function resolveHotelNameToken(raw: string): string | null {
  const token = raw.trim();
  if (!token) return null;
  if (PROPERTY_BY_ID[token]) return token;
  if (PROPERTY_BY_SLUG[token]) return PROPERTY_BY_SLUG[token].id;

  const dashed = token.toLowerCase().replace(/_/g, '-');
  if (PROPERTY_BY_ID[dashed]) return dashed;
  if (PROPERTY_BY_SLUG[dashed]) return PROPERTY_BY_SLUG[dashed].id;

  for (const alias of PROPERTY_ALIASES) {
    if (alias.match.test(token.replace(/[_\-]+/g, ' '))) return alias.id;
  }
  return null;
}

function resolvePropertyId(
  row: z.infer<typeof reviewSchema> & { hotelName?: string },
  defaultPropertyId?: string
): string | null {
  if (row.propertyId && PROPERTY_BY_ID[row.propertyId]) return row.propertyId;
  if (row.propertySlug && PROPERTY_BY_SLUG[row.propertySlug]) {
    return PROPERTY_BY_SLUG[row.propertySlug].id;
  }
  if (row.hotelName) {
    const fromHotel = resolveHotelNameToken(row.hotelName);
    if (fromHotel) return fromHotel;
  }
  if (row.propertyName) {
    const name = row.propertyName.toLowerCase().trim();
    const hit = getActiveProperties().find(
      (p) =>
        p.name.toLowerCase() === name ||
        p.shortName.toLowerCase() === name ||
        p.slug.toLowerCase() === name
    );
    if (hit) return hit.id;
    const fromName = resolveHotelNameToken(row.propertyName);
    if (fromName) return fromName;
    for (const alias of PROPERTY_ALIASES) {
      if (alias.match.test(row.propertyName)) return alias.id;
    }
  }
  if (defaultPropertyId && PROPERTY_BY_ID[defaultPropertyId]) return defaultPropertyId;
  return null;
}

function parseDate(raw?: string | null): { reviewDate: string; submittedAt: string } | null {
  return parseFlexibleDate(raw);
}

function coalesceDateRaw(...vals: unknown[]): string | undefined {
  for (const v of vals) {
    if (v == null) continue;
    const s = String(v).trim();
    if (s && s.toLowerCase() !== 'null' && s.toLowerCase() !== 'undefined') return s;
  }
  return undefined;
}

function normalizeImportRow(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const row = raw as Record<string, unknown>;
  const dateRaw = coalesceDateRaw(
    row.submittedAt,
    row.submitted_at,
    row.reviewed_datetime_utc,
    row.reviewedDatetimeUtc,
    row.reviewDate,
    row.review_date,
    row.reviewed_date,
    row.reviewedDate,
    row.date,
    row.reviewedAt,
    row.reviewed_at,
    row.publishedAt,
    row.published_at,
    row.createdAt,
    row.created_at,
    row.datetime,
    row.reviewDatePosted,
    row.reviewed,
    row.reviewed_timestamp,
    row.reviewedTimestamp
  );

  const positive = row.positiveText ?? row.positive ?? row.pros ?? null;
  const negative = row.negativeText ?? row.negative ?? row.cons ?? null;
  const title = row.title ?? null;
  const explicitText = row.text ?? row.review ?? row.comment ?? row.review_text ?? null;
  const composed = [title, positive, negative]
    .map((v) => (v == null ? '' : String(v).trim()))
    .filter(Boolean)
    .join('\n');

  let rating: unknown = row.rating ?? row.score;
  if (typeof rating === 'string' && rating.trim() !== '') {
    const n = Number(rating);
    rating = Number.isNaN(n) ? null : n;
  }

  return {
    ...row,
    id:
      (typeof row.id === 'string' && row.id) ||
      (typeof row.review_id === 'string' && row.review_id) ||
      (typeof row.reviewId === 'string' && row.reviewId) ||
      undefined,
    hotelName:
      (typeof row.hotelName === 'string' && row.hotelName) ||
      (typeof row.hotel_name === 'string' && row.hotel_name) ||
      undefined,
    propertyName:
      row.propertyName ??
      row.property_name ??
      row.property ??
      row.hotel_name ??
      row.hotelName ??
      undefined,
    sourceReviewId:
      row.sourceReviewId ?? row.source_review_id ?? row.review_id ?? row.reviewId ?? null,
    sourceUrl: row.sourceUrl ?? row.source_url ?? row.review_url ?? row.reviewUrl ?? null,
    positiveText: positive == null || positive === '' ? null : String(positive),
    negativeText: negative == null || negative === '' ? null : String(negative),
    title: title == null || title === '' ? null : String(title),
    submittedAt: dateRaw,
    reviewDate: dateRaw,
    text: explicitText != null && String(explicitText).trim() ? String(explicitText) : composed || undefined,
    language: row.language ?? row.lang ?? undefined,
    rating: rating === '' || rating == null ? null : rating,
    reviewerName:
      row.reviewerName ?? row.reviewer ?? row.guest ?? row.guest_name ?? undefined,
  };
}

function looksLikePageCardRow(row: Record<string, unknown>): boolean {
  if (row.test_id === 'review-card') return true;
  const text = String(row.review_text ?? row.text ?? '');
  return Boolean(text) && /Reviewed:\s*\d{1,2}\s+[A-Za-z]+\s+\d{4}/i.test(text);
}

function isPageCardDump(rows: unknown[]): boolean {
  if (!rows.length) return false;
  const sample = rows.slice(0, Math.min(rows.length, 200));
  let reviewCards = 0;
  let cardish = 0;
  for (const raw of sample) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const row = raw as Record<string, unknown>;
    if (row.test_id === 'review-card') reviewCards++;
    if (typeof row.test_id === 'string' || typeof row.review_text === 'string') cardish++;
    if (looksLikePageCardRow(row)) cardish++;
  }
  if (reviewCards >= 1) return true;
  return cardish >= Math.min(3, sample.length) && cardish / sample.length >= 0.4;
}

function dateFromParts(day: number, monthName: string, year: number): Date | null {
  const month = MONTHS[monthName.toLowerCase()];
  if (month == null || !day || !year) return null;
  const d = new Date(Date.UTC(year, month, day, 10, 0, 0));
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseReviewedDate(line: string): Date | null {
  const cleaned = line.replace(/\u00a0/g, ' ').trim();
  const m = cleaned.match(/Reviewed:\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/i);
  if (!m) return null;
  return dateFromParts(Number(m[1]), m[2], Number(m[3]));
}

/** Accept ISO, Reviewed: lines, "3 March 2026", "March 3, 2026", dd/mm/yyyy. */
function parseFlexibleDate(raw?: string | null): { reviewDate: string; submittedAt: string } | null {
  if (!raw) return null;
  const s = raw.replace(/\u00a0/g, ' ').trim();
  if (!s) return null;

  const reviewed = parseReviewedDate(s);
  if (reviewed) {
    return {
      reviewDate: reviewed.toISOString().slice(0, 10),
      submittedAt: reviewed.toISOString(),
    };
  }

  const dmyText = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (dmyText) {
    const d = dateFromParts(Number(dmyText[1]), dmyText[2], Number(dmyText[3]));
    if (d) {
      return { reviewDate: d.toISOString().slice(0, 10), submittedAt: d.toISOString() };
    }
  }

  const mdyText = s.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (mdyText) {
    const d = dateFromParts(Number(mdyText[2]), mdyText[1], Number(mdyText[3]));
    if (d) {
      return { reviewDate: d.toISOString().slice(0, 10), submittedAt: d.toISOString() };
    }
  }

  const dmy = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const d = new Date(Date.UTC(year, month - 1, day, 10, 0, 0));
      if (!Number.isNaN(d.getTime())) {
        return { reviewDate: d.toISOString().slice(0, 10), submittedAt: d.toISOString() };
      }
    }
  }

  // Unix seconds / ms
  if (/^\d{10}$/.test(s) || /^\d{13}$/.test(s)) {
    const ms = s.length === 13 ? Number(s) : Number(s) * 1000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      return { reviewDate: d.toISOString().slice(0, 10), submittedAt: d.toISOString() };
    }
  }

  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    return {
      reviewDate: d.toISOString().slice(0, 10),
      submittedAt: d.toISOString(),
    };
  }
  return null;
}

function extractDateFromText(text?: string | null): { reviewDate: string; submittedAt: string } | null {
  if (!text) return null;
  const m = text.replace(/\u00a0/g, ' ').match(/Reviewed:\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/i);
  if (!m) return null;
  const d = dateFromParts(Number(m[1]), m[2], Number(m[3]));
  if (!d) return null;
  return { reviewDate: d.toISOString().slice(0, 10), submittedAt: d.toISOString() };
}

function cleanBodyLines(lines: string[]): string[] {
  const stop = new Set(['helpful', 'not helpful', 'continue reading', 'show more', 'show less']);
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.replace(/\u00a0/g, ' ').trim();
    if (!line) continue;
    if (stop.has(line.toLowerCase())) continue;
    if (/^\d+\s+people?\s+found this review helpful\.?$/i.test(line)) continue;
    if (/^property response:/i.test(line)) break;
    out.push(line);
  }
  return out;
}

/** Parse a Booking.com page review-card text blob into a ReviewRecord. */
export function parsePageReviewCard(
  reviewText: string,
  propertyId: string,
  index: number,
  opts?: { isDemo?: boolean; ingestedAt?: string }
): ReviewRecord | null {
  const lines = String(reviewText || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\u00a0/g, ' ').trim())
    .filter(Boolean);

  let reviewedIdx = -1;
  let reviewedAt: Date | null = null;
  for (let i = 0; i < lines.length; i++) {
    const d = parseReviewedDate(lines[i]);
    if (d) {
      reviewedIdx = i;
      reviewedAt = d;
      break;
    }
  }
  if (reviewedIdx < 0 || !reviewedAt) return null;

  let reviewerName: string | null = lines[0] || null;
  if (
    reviewerName &&
    reviewerName.length <= 2 &&
    lines[1] &&
    /^[A-Za-z][A-Za-z .'-]{1,40}$/.test(lines[1]) &&
    !/^Reviewed:/i.test(lines[1])
  ) {
    reviewerName = lines[1];
  }

  const afterReview = lines.slice(reviewedIdx + 1);
  const title = afterReview[0] || '';
  let score: number | null = null;
  let bodyStart = 0;
  for (let i = 0; i < afterReview.length; i++) {
    const scored = afterReview[i].match(/^Scored\s+(\d+(?:\.\d+)?)\s*$/i);
    if (scored) {
      score = Number(scored[1]);
      bodyStart = i + 1;
      if (afterReview[bodyStart] && /^(\d+(?:\.\d+)?)$/.test(afterReview[bodyStart])) {
        bodyStart += 1;
      }
      break;
    }
  }

  const body = cleanBodyLines(afterReview.slice(bodyStart));
  let positiveText: string | null = null;
  let negativeText: string | null = null;
  if (body.length >= 2) {
    positiveText = body[0];
    negativeText = body.slice(1).join('\n');
  } else if (body.length === 1) {
    positiveText = body[0];
  }

  const text = [title, ...body].filter(Boolean).join('\n').trim();
  if (!text) return null;

  const iso = reviewedAt.toISOString();
  const ingestedAt = opts?.ingestedAt ?? new Date().toISOString();
  return {
    id: `import-${propertyId}-${iso.slice(0, 10)}-${String(index + 1).padStart(3, '0')}`,
    propertyId,
    source: 'Booking.com',
    sourceReviewId: null,
    sourceUrl: null,
    reviewDate: iso.slice(0, 10),
    submittedAt: iso,
    text,
    positiveText,
    negativeText,
    language: 'en',
    rating: score,
    ratingScaleMax: 10,
    reviewerName,
    ingestedAt,
    isDemo: opts?.isDemo ?? true,
  };
}

function parsePageCardObjects(rows: unknown[], opts?: ParseOptions): ParseResult {
  const propertyId = opts?.defaultPropertyId;
  if (!propertyId || !PROPERTY_BY_ID[propertyId]) {
    return {
      reviews: [],
      errors: [
        {
          row: 0,
          message:
            'Page-card dump requires a hotel selection (propertyId). Choose the property in Data import.',
        },
      ],
      format: 'page-cards',
    };
  }

  const reviews: ReviewRecord[] = [];
  const errors: { row: number; message: string }[] = [];
  const now = new Date().toISOString();
  const forceDemo = opts?.forceDemo !== false; // page cards default to demo corpus

  rows.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      errors.push({ row: idx + 1, message: 'Invalid card row' });
      return;
    }
    const row = raw as Record<string, unknown>;
    if (row.test_id && row.test_id !== 'review-card') {
      return; // skip chrome / subscores / filters
    }
    if (row.test_id !== 'review-card' && !row.review_text) {
      errors.push({ row: idx + 1, message: 'Not a review-card' });
      return;
    }
    if (row.test_id && row.test_id !== 'review-card') return;

    const text = String(row.review_text ?? '');
    if (!text.trim()) return;
    // Skip non-card blobs that slipped through without test_id
    if (!row.test_id && !/Reviewed:\s*\d/i.test(text)) return;

    const parsed = parsePageReviewCard(text, propertyId, reviews.length, {
      isDemo: forceDemo,
      ingestedAt: now,
    });
    if (!parsed) {
      if (row.test_id === 'review-card') {
        errors.push({ row: idx + 1, message: 'Could not parse review-card blob' });
      }
      return;
    }
    reviews.push(parsed);
  });

  if (!reviews.length) {
    errors.push({
      row: 0,
      message: 'No review-card rows could be parsed for the selected hotel',
    });
  }

  return { reviews, errors, format: 'page-cards' };
}

export function parseReviewObjects(rows: unknown[], opts?: ParseOptions): ParseResult {
  if (isPageCardDump(rows)) {
    return parsePageCardObjects(rows, opts);
  }

  const reviews: ReviewRecord[] = [];
  const errors: { row: number; message: string }[] = [];
  const now = new Date().toISOString();
  const forceDemo = opts?.forceDemo === true;

  rows.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      errors.push({ row: idx + 1, message: 'Invalid row' });
      return;
    }
    const rawObj = raw as Record<string, unknown>;

    // Skip page chrome (filters, subscores, etc.) quietly.
    if (
      typeof rawObj.test_id === 'string' &&
      rawObj.test_id !== 'review-card' &&
      !looksLikePageCardRow(rawObj)
    ) {
      return;
    }

    // Page-card blob inside a mixed/structured file.
    if (looksLikePageCardRow(rawObj)) {
      const propertyId =
        resolvePropertyId(
          {
            propertyId: typeof rawObj.propertyId === 'string' ? rawObj.propertyId : undefined,
            propertySlug: typeof rawObj.propertySlug === 'string' ? rawObj.propertySlug : undefined,
            propertyName: typeof rawObj.propertyName === 'string' ? rawObj.propertyName : undefined,
          },
          opts?.defaultPropertyId
        ) ?? opts?.defaultPropertyId;
      if (!propertyId || !PROPERTY_BY_ID[propertyId]) {
        errors.push({
          row: idx + 1,
          message: 'Select a hotel — page-card row has no property mapping',
        });
        return;
      }
      const card = parsePageReviewCard(String(rawObj.review_text ?? rawObj.text ?? ''), propertyId, reviews.length, {
        isDemo: forceDemo || opts?.forceDemo !== false,
        ingestedAt: now,
      });
      if (!card) {
        errors.push({ row: idx + 1, message: 'Could not parse review-card blob' });
        return;
      }
      reviews.push(card);
      return;
    }

    const parsed = reviewSchema.safeParse(normalizeImportRow(raw));
    if (!parsed.success) {
      errors.push({ row: idx + 1, message: parsed.error.issues[0]?.message ?? 'Invalid row' });
      return;
    }
    const row = parsed.data;
    const propertyId = resolvePropertyId(row, opts?.defaultPropertyId);
    if (!propertyId) {
      errors.push({ row: idx + 1, message: 'Unknown or missing property mapping' });
      return;
    }

    const text =
      row.text?.trim() ||
      [row.positiveText, row.negativeText].filter(Boolean).join('\n').trim();
    if (!text) {
      errors.push({ row: idx + 1, message: 'Missing review text' });
      return;
    }

    const dateInfo =
      parseDate(row.submittedAt ?? row.reviewDate) || extractDateFromText(text);
    if (!dateInfo) {
      errors.push({ row: idx + 1, message: 'Invalid or missing review date' });
      return;
    }

    if (row.rating != null && (row.rating < 0 || row.rating > (row.ratingScaleMax ?? 10))) {
      errors.push({ row: idx + 1, message: 'Rating out of scale' });
      return;
    }

    const id = row.id ?? `import-${propertyId}-${dateInfo.reviewDate}-${idx + 1}`;
    reviews.push({
      id,
      propertyId,
      source: row.source === 'demo' ? 'demo' : 'Booking.com',
      sourceReviewId: row.sourceReviewId ?? null,
      sourceUrl: row.sourceUrl ?? null,
      reviewDate: dateInfo.reviewDate,
      submittedAt: dateInfo.submittedAt,
      text,
      positiveText: row.positiveText ?? null,
      negativeText: row.negativeText ?? null,
      language: row.language ?? null,
      rating: row.rating ?? null,
      ratingScaleMax: row.ratingScaleMax ?? 10,
      reviewerName: row.reviewerName ?? null,
      ingestedAt: now,
      isDemo: opts?.forceDemo ?? row.isDemo ?? false,
    });
  });

  return { reviews, errors, format: 'structured' };
}

/** Minimal CSV: header row required. Supports common Booking.com export-ish columns. */
export function parseCsv(content: string, opts?: ParseOptions): ParseResult {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim().length);
  if (lines.length < 2) {
    return {
      reviews: [],
      errors: [{ row: 0, message: 'CSV must include a header and at least one data row' }],
      format: 'structured',
    };
  }

  const headers = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const objects: Record<string, unknown>[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const obj: Record<string, unknown> = {};
    headers.forEach((h, j) => {
      obj[h] = cols[j] ?? '';
    });

    const ratingRaw = obj['rating'] ?? obj['score'] ?? obj['review_score'];
    const rating = ratingRaw === '' || ratingRaw == null ? null : Number(ratingRaw);

    objects.push({
      id: String(obj['id'] || obj['review_id'] || '') || undefined,
      propertyId: String(obj['propertyid'] || obj['property_id'] || '') || undefined,
      propertySlug: String(obj['propertyslug'] || obj['property_slug'] || '') || undefined,
      propertyName:
        String(obj['property'] || obj['propertyname'] || obj['property_name'] || '') || undefined,
      sourceReviewId: String(obj['sourcereviewid'] || obj['source_review_id'] || '') || null,
      submittedAt: String(
        obj['submittedat'] || obj['submitted_at'] || obj['date'] || obj['review_date'] || ''
      ),
      reviewDate: String(obj['reviewdate'] || obj['review_date'] || obj['date'] || ''),
      text: String(obj['text'] || obj['review'] || obj['comment'] || obj['review_text'] || ''),
      positiveText: String(obj['positivetext'] || obj['positive'] || obj['pros'] || '') || null,
      negativeText: String(obj['negativetext'] || obj['negative'] || obj['cons'] || '') || null,
      language: String(obj['language'] || obj['lang'] || '') || null,
      rating: rating != null && !Number.isNaN(rating) ? rating : null,
      reviewerName: String(obj['reviewername'] || obj['reviewer'] || obj['guest'] || '') || null,
      isDemo: String(obj['isdemo'] || obj['is_demo'] || '').toLowerCase() === 'true',
    });
  }

  return parseReviewObjects(objects, opts);
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

export function parseJsonPayload(payload: unknown, opts?: ParseOptions): ParseResult {
  if (Array.isArray(payload)) return parseReviewObjects(payload, opts);
  if (payload && typeof payload === 'object' && Array.isArray((payload as { reviews?: unknown }).reviews)) {
    return parseReviewObjects((payload as { reviews: unknown[] }).reviews, opts);
  }
  return {
    reviews: [],
    errors: [{ row: 0, message: 'JSON must be an array or { reviews: [] }' }],
    format: 'structured',
  };
}

export function guessPropertyIdFromFilename(name: string): string | null {
  const normalized = name.replace(/[_\-]+/g, ' ');
  for (const alias of PROPERTY_ALIASES) {
    if (alias.match.test(normalized) || alias.match.test(name)) return alias.id;
  }
  return null;
}

import { createHash } from 'crypto';
import type { ProviderReview } from '@/lib/booking-sync/types';
import type { ReviewRecord } from '@/lib/types/reviews';

function parseTimestamp(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  // Booking.com docs use "YYYY-MM-DD HH:mm:ss" (UTC-like wall clock).
  const normalised = raw.trim().includes('T') ? raw.trim() : raw.trim().replace(' ', 'T') + 'Z';
  const d = new Date(normalised);
  if (Number.isNaN(d.getTime())) {
    const fallback = new Date(raw.trim());
    if (Number.isNaN(fallback.getTime())) return null;
    return fallback.toISOString();
  }
  return d.toISOString();
}

function buildText(parts: {
  headline: string | null;
  positiveText: string | null;
  negativeText: string | null;
}): string | null {
  const chunks = [parts.positiveText, parts.negativeText].filter(
    (v): v is string => Boolean(v?.trim())
  );
  if (chunks.length) return chunks.join('\n').trim();
  if (parts.headline?.trim()) return parts.headline.trim();
  return null;
}

export function stableReviewId(
  propertyId: string,
  sourceReviewId: string
): string {
  const digest = createHash('sha256')
    .update(`booking:${propertyId}:${sourceReviewId}`)
    .digest('hex')
    .slice(0, 24);
  return `bcom-${digest}`;
}

/**
 * Map a validated provider review into the existing ReviewRecord shape.
 * Returns null when there is no preservable review text (score-only rows are skipped).
 */
export function providerReviewToRecord(
  review: ProviderReview,
  propertyId: string
): ReviewRecord | null {
  const submittedAt = parseTimestamp(review.createdAt);
  if (!submittedAt) return null;

  const text = buildText({
    headline: review.headline,
    positiveText: review.positiveText,
    negativeText: review.negativeText,
  });
  if (!text) return null;

  const now = new Date().toISOString();
  return {
    id: stableReviewId(propertyId, review.sourceReviewId),
    propertyId,
    source: 'Booking.com',
    sourceReviewId: review.sourceReviewId,
    sourceUrl: review.sourceUrl,
    reviewDate: submittedAt.slice(0, 10),
    submittedAt,
    text,
    positiveText: review.positiveText,
    negativeText: review.negativeText,
    language: review.language,
    rating: review.rating,
    ratingScaleMax: review.ratingScaleMax || 10,
    reviewerName: review.reviewerName,
    ingestedAt: now,
    isDemo: false,
    propertyReplyText: review.propertyReplyText,
    propertyReplyUpdatedAt: review.propertyReplyUpdatedAt
      ? parseTimestamp(review.propertyReplyUpdatedAt)
      : null,
    raw: {
      ...review.raw,
      lastChangedAt: review.lastChangedAt,
      bookingPropertyId: review.bookingPropertyId,
    },
  };
}

export function contentFingerprint(
  r: Pick<
    ReviewRecord,
    | 'text'
    | 'positiveText'
    | 'negativeText'
    | 'rating'
    | 'reviewerName'
    | 'language'
    | 'propertyReplyText'
  >
): string {
  return [
    r.text,
    r.positiveText ?? '',
    r.negativeText ?? '',
    r.rating ?? '',
    r.reviewerName ?? '',
    r.language ?? '',
    r.propertyReplyText ?? '',
  ].join('|');
}

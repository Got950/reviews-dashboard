import { z } from 'zod';
import { isAllowedPropertyId } from '@/lib/booking-sync/config';
import { createBookingProvider } from '@/lib/booking-sync/provider';
import { loadBookingSyncConfig } from '@/lib/booking-sync/config';
import type { ReviewReplyRecord } from '@/lib/booking-sync/types';
import { listSyncProperties } from '@/lib/db/booking-sync';
import { query, withTransaction } from '@/lib/db/pool';

type ReplyRow = {
  id: string;
  review_id: string;
  property_id: string;
  source_review_id: string;
  booking_property_id: string;
  reply_text: string;
  status: ReviewReplyRecord['status'];
  submitted_by: string | null;
  provider_ruid: string | null;
  error_message: string | null;
  created_at: string | Date;
  updated_at: string | Date;
  submitted_at: string | Date | null;
};

function toIso(value: string | Date | null): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return new Date(value).toISOString();
}

function mapReplyRow(row: ReplyRow): ReviewReplyRecord {
  return {
    id: Number(row.id),
    reviewId: row.review_id,
    propertyId: row.property_id,
    sourceReviewId: row.source_review_id,
    bookingPropertyId: row.booking_property_id,
    replyText: row.reply_text,
    status: row.status,
    submittedBy: row.submitted_by,
    providerRuid: row.provider_ruid,
    errorMessage: row.error_message,
    createdAt: toIso(row.created_at)!,
    updatedAt: toIso(row.updated_at)!,
    submittedAt: toIso(row.submitted_at),
  };
}

export const replyBodySchema = z.object({
  reply: z
    .string()
    .trim()
    .min(1, 'Reply text is required')
    .max(4000, 'Reply text is too long'),
  submittedBy: z.string().trim().max(120).optional(),
});

/**
 * Booking.com docs: cannot respond to reviews which have a score but no written comments.
 */
export function canReplyToReview(review: {
  text: string;
  positiveText: string | null;
  negativeText: string | null;
  isDemo: boolean;
  sourceReviewId: string | null;
}): { ok: true } | { ok: false; reason: string } {
  if (review.isDemo) {
    return {
      ok: false,
      reason: 'Demo reviews cannot be replied to via the Booking.com API',
    };
  }
  if (!review.sourceReviewId) {
    return { ok: false, reason: 'Review is missing a Booking.com source review ID' };
  }
  const hasWritten =
    Boolean(review.positiveText?.trim()) ||
    Boolean(review.negativeText?.trim()) ||
    Boolean(review.text?.trim());
  if (!hasWritten) {
    return {
      ok: false,
      reason: 'Booking.com does not allow replies to score-only reviews with no written comments',
    };
  }
  return { ok: true };
}

export async function getLatestReplyForReview(
  reviewId: string
): Promise<ReviewReplyRecord | null> {
  const { rows } = await query<ReplyRow>(
    `SELECT * FROM booking_review_replies
     WHERE review_id = $1
     ORDER BY created_at DESC
     LIMIT 1`,
    [reviewId]
  );
  return rows[0] ? mapReplyRow(rows[0]) : null;
}

export async function submitReviewReply(input: {
  reviewId: string;
  reply: string;
  submittedBy?: string | null;
}): Promise<{ reply: ReviewReplyRecord; alreadyExists?: boolean }> {
  const cfg = loadBookingSyncConfig();
  const provider = createBookingProvider(cfg);

  const { rows: reviewRows } = await query<{
    id: string;
    property_id: string;
    source_review_id: string | null;
    text: string;
    positive_text: string | null;
    negative_text: string | null;
    is_demo: boolean;
  }>(
    `SELECT id, property_id, source_review_id, text, positive_text, negative_text, is_demo
     FROM reviews WHERE id = $1 LIMIT 1`,
    [input.reviewId]
  );
  const review = reviewRows[0];
  if (!review) {
    throw new Error('Review not found');
  }
  if (!isAllowedPropertyId(review.property_id)) {
    throw new Error('Property is outside the four-property allowlist');
  }

  const eligible = canReplyToReview({
    text: review.text,
    positiveText: review.positive_text,
    negativeText: review.negative_text,
    isDemo: review.is_demo,
    sourceReviewId: review.source_review_id,
  });
  if (!eligible.ok) {
    throw new Error(eligible.reason);
  }

  const existing = await getLatestReplyForReview(input.reviewId);
  if (existing && (existing.status === 'pending' || existing.status === 'submitted')) {
    return { reply: existing, alreadyExists: true };
  }

  const properties = await listSyncProperties();
  const property = properties.find((p) => p.id === review.property_id);
  if (!property?.bookingPropertyId) {
    throw new Error(
      'Booking.com property ID is not configured for this property'
    );
  }

  if (!provider.isLiveEnabled()) {
    throw new Error(
      'Live Booking.com provider is not configured. Reply submission is awaiting credentials.'
    );
  }

  const replyText = input.reply.trim();
  let replyId: number;

  await withTransaction(async (client) => {
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO booking_review_replies (
         review_id, property_id, source_review_id, booking_property_id,
         reply_text, status, submitted_by, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, 'pending', $6, now(), now())
       RETURNING id::text AS id`,
      [
        review.id,
        review.property_id,
        review.source_review_id,
        property.bookingPropertyId,
        replyText,
        input.submittedBy ?? null,
      ]
    );
    replyId = Number(inserted.rows[0]!.id);
  });

  try {
    const result = await provider.postReviewReply({
      bookingPropertyId: property.bookingPropertyId,
      sourceReviewId: review.source_review_id!,
      reply: replyText,
    });

    if (!result.ok) {
      await query(
        `UPDATE booking_review_replies SET
           status = 'failed',
           error_message = $2,
           provider_ruid = $3,
           updated_at = now()
         WHERE id = $1`,
        [replyId!, 'Booking.com rejected the reply', result.ruid]
      );
      throw new Error('Booking.com rejected the reply');
    }

    await withTransaction(async (client) => {
      await client.query(
        `UPDATE booking_review_replies SET
           status = 'submitted',
           provider_ruid = $2,
           submitted_at = now(),
           updated_at = now(),
           error_message = NULL
         WHERE id = $1`,
        [replyId!, result.ruid]
      );
      // Persist locally only after Booking.com confirms acceptance (moderation may still delay public visibility).
      await client.query(
        `UPDATE reviews SET
           property_reply_text = $2,
           property_reply_updated_at = now()
         WHERE id = $1`,
        [review.id, replyText]
      );
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Reply submission failed';
    await query(
      `UPDATE booking_review_replies SET
         status = 'failed',
         error_message = $2,
         updated_at = now()
       WHERE id = $1 AND status = 'pending'`,
      [replyId!, message]
    );
    throw err;
  }

  const saved = await getLatestReplyForReview(input.reviewId);
  if (!saved) throw new Error('Reply record missing after submission');
  return { reply: saved };
}

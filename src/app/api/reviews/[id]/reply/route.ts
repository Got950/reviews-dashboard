import { z } from 'zod';
import { clientKey, rateLimit, requireAppAccess } from '@/lib/api/access';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import {
  canReplyToReview,
  getLatestReplyForReview,
  replyBodySchema,
  submitReviewReply,
} from '@/lib/db/booking-replies';
import { isAllowedPropertyId } from '@/lib/booking-sync/config';
import { query } from '@/lib/db/pool';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const reply = await getLatestReplyForReview(id);
    const { rows } = await query<{
      property_reply_text: string | null;
      property_reply_updated_at: string | Date | null;
      text: string;
      positive_text: string | null;
      negative_text: string | null;
      is_demo: boolean;
      source_review_id: string | null;
      property_id: string;
    }>(
      `SELECT property_reply_text, property_reply_updated_at, text, positive_text,
              negative_text, is_demo, source_review_id, property_id
       FROM reviews WHERE id = $1`,
      [id]
    );
    const review = rows[0];
    if (!review) return jsonError('Review not found', 404);
    if (!isAllowedPropertyId(review.property_id)) {
      return jsonError('Property is outside the allowlist', 403);
    }

    const eligibility = canReplyToReview({
      text: review.text,
      positiveText: review.positive_text,
      negativeText: review.negative_text,
      isDemo: review.is_demo,
      sourceReviewId: review.source_review_id,
    });

    return Response.json({
      existingReplyText: review.property_reply_text,
      existingReplyUpdatedAt: review.property_reply_updated_at,
      submission: reply,
      canReply: eligibility.ok,
      canReplyReason: eligibility.ok ? null : eligibility.reason,
    });
  } catch (e: unknown) {
    return handleRouteError(e, 'Failed to load reply status');
  }
}

export async function POST(req: Request, ctx: Ctx) {
  try {
    const denied = requireAppAccess(req);
    if (denied) return denied;

    const limited = rateLimit(clientKey(req, 'review-reply'), 10, 60_000);
    if (limited) return limited;

    const { id } = await ctx.params;
    const body = await req.json().catch(() => null);
    const parsed = replyBodySchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(parsed.error.issues[0]?.message ?? 'Invalid reply payload', 400);
    }

    const result = await submitReviewReply({
      reviewId: id,
      reply: parsed.data.reply,
      submittedBy: parsed.data.submittedBy ?? null,
    });

    if (result.alreadyExists) {
      return Response.json(
        {
          ok: true,
          alreadyExists: true,
          message: 'A reply is already pending or submitted for this review',
          reply: result.reply,
        },
        { status: 200 }
      );
    }

    return Response.json({
      ok: true,
      alreadyExists: false,
      message:
        'Reply accepted by Booking.com. Public visibility may be delayed pending moderation.',
      reply: result.reply,
    });
  } catch (e: unknown) {
    if (e instanceof z.ZodError) {
      return jsonError(e.issues[0]?.message ?? 'Invalid reply', 400);
    }
    const msg = e instanceof Error ? e.message : 'Reply submission failed';
    if (
      /not found|allowlist|Demo reviews|score-only|not configured|awaiting credentials|missing a Booking/i.test(
        msg
      )
    ) {
      return jsonError(msg, 400);
    }
    if (/rejected the reply/i.test(msg)) {
      return jsonError(msg, 502);
    }
    return handleRouteError(e, 'Reply submission failed');
  }
}

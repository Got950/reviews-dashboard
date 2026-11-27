'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getClientAccessHeaders, setClientAccessToken } from '@/lib/api/client-headers';
import type { EnrichedReview } from '@/lib/types/reviews';

type ReplyStatusResponse = {
  existingReplyText: string | null;
  existingReplyUpdatedAt: string | Date | null;
  submission: {
    status: 'pending' | 'submitted' | 'failed';
    replyText: string;
    errorMessage: string | null;
    submittedAt: string | null;
  } | null;
  canReply: boolean;
  canReplyReason: string | null;
};

export default function ReviewReplyPanel({ review }: { review: EnrichedReview }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['review-reply', review.id],
    queryFn: async () => {
      const res = await fetch(`/api/reviews/${encodeURIComponent(review.id)}/reply`);
      if (!res.ok) throw new Error('Failed to load reply status');
      return res.json() as Promise<ReplyStatusResponse>;
    },
  });

  async function submit() {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      if (accessToken.trim()) setClientAccessToken(accessToken);
      const res = await fetch(`/api/reviews/${encodeURIComponent(review.id)}/reply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getClientAccessHeaders(),
        },
        body: JSON.stringify({ reply: draft }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Reply submission failed');
      setMessage(json.message || 'Reply submitted');
      setDraft('');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['review-reply', review.id] }),
        qc.invalidateQueries({ queryKey: ['reviews'] }),
      ]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Reply submission failed');
    } finally {
      setBusy(false);
    }
  }

  const existing =
    data?.existingReplyText ||
    review.propertyReplyText ||
    data?.submission?.replyText ||
    null;

  if (isLoading) {
    return (
      <div className="mt-4 border-t border-[var(--border)] pt-4">
        <p className="text-xs text-[var(--text-muted)]">Loading reply status…</p>
      </div>
    );
  }

  // Hide empty reply chrome when replies are unavailable (e.g. DEMO reviews).
  if (!data?.canReply && !existing) {
    return null;
  }

  return (
    <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-4">
      <h4 className="text-sm font-semibold">Property reply</h4>

      {existing ? (
        <div className="rounded-lg border border-[var(--border)] bg-white/[0.03] p-3 text-sm">
          <div className="text-xs uppercase text-[var(--text-muted)]">Existing reply</div>
          <p className="mt-1 whitespace-pre-wrap">{existing}</p>
        </div>
      ) : null}

      {data?.submission ? (
        <p className="text-xs">
          Submission status:{' '}
          <span
            className={
              data.submission.status === 'submitted'
                ? 'text-emerald-300'
                : data.submission.status === 'failed'
                  ? 'text-[var(--negative)]'
                  : 'text-[var(--warning)]'
            }
          >
            {data.submission.status}
          </span>
          {data.submission.errorMessage ? ` — ${data.submission.errorMessage}` : ''}
        </p>
      ) : null}

      {data?.canReply ? (
        <>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={4}
            placeholder="Write a property response…"
            className="w-full rounded-lg border border-[var(--border)] bg-transparent px-3 py-2 text-sm"
          />
          <input
            type="password"
            value={accessToken}
            onChange={(e) => setAccessToken(e.target.value)}
            placeholder="Access token (if required)"
            className="w-full rounded-lg border border-[var(--border)] bg-transparent px-3 py-2 text-sm"
          />
          <button
            type="button"
            disabled={busy || !draft.trim()}
            onClick={() => void submit()}
            className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm hover:bg-white/5 disabled:opacity-50"
          >
            {busy ? 'Submitting…' : 'Submit reply to Booking.com'}
          </button>
        </>
      ) : null}

      {message ? <p className="text-xs text-emerald-300">{message}</p> : null}
      {error ? <p className="text-xs text-[var(--negative)]">{error}</p> : null}
    </div>
  );
}

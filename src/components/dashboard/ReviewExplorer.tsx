'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useMemo, useState } from 'react';
import type { PropertyConfig } from '@/data/properties';
import { ASPECT_BY_ID } from '@/lib/aspects/taxonomy';
import type { EnrichedReview, SortDir, SortKey } from '@/lib/types/reviews';
import ReviewReplyPanel from '@/components/dashboard/ReviewReplyPanel';

type Props = {
  reviews: EnrichedReview[];
  properties: PropertyConfig[];
  focusReviewId?: string | null;
  focusReview?: EnrichedReview | null;
  loading?: boolean;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  sortKey: SortKey;
  sortDir: SortDir;
  onPageChange: (page: number) => void;
  onSortChange: (key: SortKey, dir: SortDir) => void;
};

export default function ReviewExplorer({
  reviews,
  properties,
  focusReviewId,
  focusReview,
  loading,
  page,
  total,
  totalPages,
  sortKey,
  sortDir,
  onPageChange,
  onSortChange,
}: Props) {
  const byId = useMemo(
    () => new Map(properties.map((p) => [p.id, p])),
    [properties]
  );
  const [openId, setOpenId] = useState<string | null>(focusReviewId ?? null);

  useEffect(() => {
    if (focusReviewId) setOpenId(focusReviewId);
  }, [focusReviewId]);

  const openReview =
    reviews.find((r) => r.id === openId) ??
    (focusReview && focusReview.id === openId ? focusReview : null);

  function onSort(key: SortKey) {
    if (key === sortKey) onSortChange(key, sortDir === 'asc' ? 'desc' : 'asc');
    else onSortChange(key, 'desc');
  }

  if (loading) {
    return (
      <div className="azzurro-card p-6 text-sm" style={{ color: 'var(--vc-text-2)' }}>
        Loading reviews…
      </div>
    );
  }

  return (
    <section className="azzurro-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="vc-table min-w-full">
          <thead>
            <tr>
              <Th label="Property" active={sortKey === 'property'} dir={sortDir} onClick={() => onSort('property')} />
              <Th label="Date" active={sortKey === 'date'} dir={sortDir} onClick={() => onSort('date')} />
              <Th label="Rating" active={sortKey === 'rating'} dir={sortDir} onClick={() => onSort('rating')} />
              <Th label="Sentiment" active={sortKey === 'sentiment'} dir={sortDir} onClick={() => onSort('sentiment')} />
              <th>Review</th>
              <th>Aspects</th>
            </tr>
          </thead>
          <tbody>
            {reviews.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ color: 'var(--vc-text-2)' }}>
                  No reviews match your filters.
                </td>
              </tr>
            ) : (
              reviews.map((r) => {
                const prop = byId.get(r.propertyId);
                return (
                  <tr key={r.id}>
                    <td>
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ background: prop?.color ?? 'var(--vc-brand-500)' }}
                        />
                        {prop?.shortName ?? r.propertyId}
                      </div>
                    </td>
                    <td className="vc-num whitespace-nowrap">{r.reviewDate}</td>
                    <td className="vc-num">{r.rating != null ? r.rating.toFixed(1) : '—'}</td>
                    <td>
                      <SentimentPill label={r.analysis?.sentiment} />
                    </td>
                    <td className="max-w-md">
                      <div className="line-clamp-2" style={{ color: 'var(--vc-text-2)' }}>
                        {r.text}
                      </div>
                      <button type="button" className="vc-link mt-1 text-xs" onClick={() => setOpenId(r.id)}>
                        Open
                      </button>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {(r.analysis?.aspects ?? []).slice(0, 3).map((a) => (
                          <span
                            key={a.aspect}
                            className="px-2 py-0.5 text-[11px]"
                            style={{
                              borderRadius: 'var(--vc-radius-4)',
                              background: 'var(--vc-bg-raised)',
                              color: 'var(--vc-text-2)',
                            }}
                          >
                            {ASPECT_BY_ID[a.aspect]?.label ?? a.aspect}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div
        className="flex items-center justify-between px-4 py-3 text-sm"
        style={{ borderTop: '1px solid var(--vc-divider)' }}
      >
        <span style={{ color: 'var(--vc-text-2)' }}>
          {total} review{total === 1 ? '' : 's'} · page {page} of {totalPages}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(Math.max(1, page - 1))}
            className="vc-btn vc-btn-secondary vc-btn-sm"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
            className="vc-btn vc-btn-secondary vc-btn-sm"
          >
            Next
          </button>
        </div>
      </div>

      <ReviewDetail
        review={openReview}
        propertyName={openReview ? byId.get(openReview.propertyId)?.name : undefined}
        open={Boolean(openId)}
        onOpenChange={(o) => !o && setOpenId(null)}
      />
    </section>
  );
}

function Th({
  label,
  active,
  dir,
  onClick,
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  onClick: () => void;
}) {
  return (
    <th
      className="cursor-pointer select-none"
      onClick={onClick}
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      {label} {active ? (dir === 'asc' ? '▲' : '▼') : ''}
    </th>
  );
}

function SentimentPill({ label }: { label?: string }) {
  if (!label) return <span className="text-[var(--text-muted)]">—</span>;
  const color =
    label === 'positive' ? 'text-[var(--positive)]' : label === 'negative' ? 'text-[var(--negative)]' : 'text-[var(--neutral)]';
  return <span className={`capitalize ${color}`}>{label}</span>;
}

function ReviewDetail({
  review,
  propertyName,
  open,
  onOpenChange,
}: {
  review: EnrichedReview | null;
  propertyName?: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[1000]" style={{ background: 'rgba(0,0,0,.5)' }} />
        <Dialog.Content
          className="fixed z-[1001] left-1/2 top-1/2 w-[92vw] max-w-xl -translate-x-1/2 -translate-y-1/2 p-6"
          style={{
            borderRadius: 'var(--vc-radius-12)',
            border: '1px solid var(--vc-border)',
            background: 'var(--vc-bg-surface)',
            boxShadow: 'var(--vc-shadow-modal)',
          }}
        >
          <Dialog.Title className="text-base font-semibold" style={{ color: 'var(--vc-text-soft)' }}>
            Review detail
          </Dialog.Title>
          {review ? (
            <>
              <Dialog.Description className="mt-1 text-xs text-[var(--text-muted)]">
                {propertyName ?? review.propertyId} · {review.reviewDate}
                {review.isDemo ? ' · DEMO' : ''}
              </Dialog.Description>

              <div className="mt-4 space-y-3 text-sm">
                {review.positiveText ? (
                  <div>
                    <div className="text-xs uppercase text-[var(--positive)]">Positive</div>
                    <p className="mt-1 whitespace-pre-wrap">{review.positiveText}</p>
                  </div>
                ) : null}
                {review.negativeText ? (
                  <div>
                    <div className="text-xs uppercase text-[var(--negative)]">Negative</div>
                    <p className="mt-1 whitespace-pre-wrap">{review.negativeText}</p>
                  </div>
                ) : null}
                <div>
                  <div className="text-xs uppercase text-[var(--text-muted)]">Full text</div>
                  <p className="mt-1 whitespace-pre-wrap leading-7">{review.text}</p>
                </div>
                <div className="flex flex-wrap gap-2 border-t border-[var(--border)] pt-3 text-xs">
                  <span>Rating: {review.rating != null ? `${review.rating}/${review.ratingScaleMax}` : '—'}</span>
                  <span>·</span>
                  <span>Sentiment: {review.analysis?.sentiment ?? '—'}</span>
                </div>
                {(review.analysis?.aspects?.length ?? 0) > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {review.analysis!.aspects.map((a) => (
                      <span
                        key={a.aspect}
                        className="rounded-full border border-[var(--border)] px-2 py-0.5 text-xs"
                      >
                        {ASPECT_BY_ID[a.aspect]?.label ?? a.aspect}: {a.sentiment}
                      </span>
                    ))}
                  </div>
                )}
                <ReviewReplyPanel review={review} />
              </div>
            </>
          ) : (
            <p className="mt-3 text-sm text-[var(--text-muted)]">Review not found in the current result set.</p>
          )}

          <div className="mt-5 flex justify-end">
            <Dialog.Close asChild>
              <button type="button" className="vc-btn vc-btn-secondary vc-btn-sm">
                Close
              </button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

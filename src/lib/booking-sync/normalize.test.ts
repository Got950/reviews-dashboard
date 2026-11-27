import { describe, expect, it } from 'vitest';
import {
  contentFingerprint,
  providerReviewToRecord,
  stableReviewId,
} from '@/lib/booking-sync/normalize';
import type { ProviderReview } from '@/lib/booking-sync/types';

function sample(partial?: Partial<ProviderReview>): ProviderReview {
  return {
    sourceReviewId: 'Qr-j8xe_5As',
    bookingPropertyId: '1234567890',
    reviewerName: 'John',
    createdAt: '2018-05-13 12:16:33',
    lastChangedAt: '2018-05-13 12:16:33',
    rating: 9.5,
    ratingScaleMax: 10,
    positiveText: 'Great stay',
    negativeText: 'Slow wifi',
    headline: 'Nice hotel',
    language: 'en',
    sourceUrl: null,
    propertyReplyText: null,
    propertyReplyUpdatedAt: null,
    raw: { review_id: 'Qr-j8xe_5As' },
    ...partial,
  };
}

describe('provider review normalisation', () => {
  it('maps authorised fields without fabricating missing values', () => {
    const record = providerReviewToRecord(sample({ sourceUrl: null, language: null }), 'azzurro-potts-point');
    expect(record).not.toBeNull();
    expect(record!.source).toBe('Booking.com');
    expect(record!.isDemo).toBe(false);
    expect(record!.sourceReviewId).toBe('Qr-j8xe_5As');
    expect(record!.sourceUrl).toBeNull();
    expect(record!.language).toBeNull();
    expect(record!.positiveText).toBe('Great stay');
    expect(record!.negativeText).toBe('Slow wifi');
    expect(record!.text).toContain('Great stay');
  });

  it('skips score-only reviews with no preservable text', () => {
    const record = providerReviewToRecord(
      sample({
        positiveText: null,
        negativeText: null,
        headline: null,
      }),
      'azzurro-potts-point'
    );
    expect(record).toBeNull();
  });

  it('uses stable ids for duplicate detection keys', () => {
    const a = stableReviewId('azzurro-potts-point', 'abc');
    const b = stableReviewId('azzurro-potts-point', 'abc');
    const c = stableReviewId('azzurro-central-sydney', 'abc');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('fingerprints content for update detection', () => {
    const record = providerReviewToRecord(sample(), 'azzurro-potts-point')!;
    const same = contentFingerprint(record);
    const changed = contentFingerprint({ ...record, rating: 8 });
    expect(same).not.toBe(changed);
  });
});

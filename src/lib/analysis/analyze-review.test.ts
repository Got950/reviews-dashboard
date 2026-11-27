import { describe, expect, it } from 'vitest';
import { analyzeReviewText } from './analyze-review';

const base = {
  id: 't1',
  text: '',
  positiveText: null as string | null,
  negativeText: null as string | null,
};

describe('analyzeReviewText', () => {
  it('classifies clearly positive text', () => {
    const result = analyzeReviewText({
      ...base,
      text: 'Amazing stay! Spotless room, friendly staff, and perfect location.',
    });
    expect(result.sentiment).toBe('positive');
    expect(result.aspects.map((a) => a.aspect)).toEqual(
      expect.arrayContaining(['cleanliness', 'staff', 'location'])
    );
  });

  it('classifies clearly negative text', () => {
    const result = analyzeReviewText({
      ...base,
      text: 'Terrible experience. Dirty room, rude staff, and slow wifi.',
    });
    expect(result.sentiment).toBe('negative');
    expect(result.aspects.some((a) => a.aspect === 'cleanliness')).toBe(true);
    expect(result.aspects.some((a) => a.aspect === 'wifi')).toBe(true);
  });

  it('handles empty text as neutral with no aspects', () => {
    const result = analyzeReviewText({ ...base, text: '   ' });
    expect(result.sentiment).toBe('neutral');
    expect(result.aspects).toHaveLength(0);
    expect(result.confidence).toBe(0);
  });

  it('supports multiple aspects on one review', () => {
    const result = analyzeReviewText({
      ...base,
      text: 'Great location and comfortable bed, but check-in was confusing and breakfast was limited.',
    });
    expect(result.aspects.length).toBeGreaterThanOrEqual(2);
  });

  it('uses pros/cons fields for aspect sentiment bias', () => {
    const result = analyzeReviewText({
      ...base,
      text: 'Mixed stay overall.',
      positiveText: 'The staff were helpful and friendly.',
      negativeText: 'The wifi was slow and unreliable.',
    });
    const staff = result.aspects.find((a) => a.aspect === 'staff');
    const wifi = result.aspects.find((a) => a.aspect === 'wifi');
    expect(staff?.sentiment).toBe('positive');
    expect(wifi?.sentiment).toBe('negative');
  });

  it('handles negation-ish negative phrasing', () => {
    const result = analyzeReviewText({
      ...base,
      text: 'Not clean at all. Would not recommend the dirty bathroom.',
    });
    expect(result.sentiment).toBe('negative');
  });

  it('does not invent aspects for unrelated text', () => {
    const result = analyzeReviewText({
      ...base,
      text: 'Thanks for having us.',
    });
    expect(result.aspects).toHaveLength(0);
  });

  it('tags noise separately from room condition', () => {
    const result = analyzeReviewText({
      ...base,
      text: 'The bed was comfortable but the thin walls made it very noisy at night.',
    });
    expect(result.aspects.some((a) => a.aspect === 'noise')).toBe(true);
    expect(result.aspects.some((a) => a.aspect === 'room_comfort')).toBe(true);
  });
});

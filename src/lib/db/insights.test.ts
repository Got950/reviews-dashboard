import { describe, expect, it } from 'vitest';
import { ANALYSIS_VERSION } from '@/lib/aspects/taxonomy';
import {
  buildInsightScopeHash,
  INSIGHT_PROMPT_VERSION,
  reviewSetFingerprint,
} from './insights';

describe('insight cache keys', () => {
  it('produces stable scope hashes for identical inputs', () => {
    const input = {
      propertyId: 'all',
      dateFrom: null,
      dateTo: null,
      sentiment: 'all',
      aspect: 'all',
      search: '',
      minRating: 0,
      maxRating: 10,
      sampleSize: 48,
      reviewFingerprint: 'abc',
      weekStart: '2024-08-12',
    };
    expect(buildInsightScopeHash(input)).toBe(buildInsightScopeHash(input));
  });

  it('changes when analysis or prompt version inputs change via fingerprint', () => {
    const a = buildInsightScopeHash({
      propertyId: 'all',
      dateFrom: null,
      dateTo: null,
      sentiment: 'all',
      aspect: 'all',
      search: '',
      minRating: 0,
      maxRating: 10,
      sampleSize: 10,
      reviewFingerprint: 'fp-a',
      weekStart: '2024-08-12',
    });
    const b = buildInsightScopeHash({
      propertyId: 'all',
      dateFrom: null,
      dateTo: null,
      sentiment: 'all',
      aspect: 'all',
      search: '',
      minRating: 0,
      maxRating: 10,
      sampleSize: 10,
      reviewFingerprint: 'fp-b',
      weekStart: '2024-08-12',
    });
    expect(a).not.toBe(b);
    expect(ANALYSIS_VERSION).toBeTruthy();
    expect(INSIGHT_PROMPT_VERSION).toBeTruthy();
  });

  it('invalidates cache when the ISO week rolls over', () => {
    const base = {
      propertyId: 'all',
      dateFrom: null,
      dateTo: null,
      sentiment: 'all',
      aspect: 'all',
      search: '',
      minRating: 0,
      maxRating: 10,
      sampleSize: 10,
      reviewFingerprint: 'fp-same',
    };
    const thisWeek = buildInsightScopeHash({ ...base, weekStart: '2024-08-12' });
    const nextWeek = buildInsightScopeHash({ ...base, weekStart: '2024-08-19' });
    expect(thisWeek).not.toBe(nextWeek);
  });

  it('fingerprints review sets independently of order', () => {
    const a = reviewSetFingerprint([
      { id: '2', analysis: { version: '1.0.0' } },
      { id: '1', analysis: { version: '1.0.0' } },
    ]);
    const b = reviewSetFingerprint([
      { id: '1', analysis: { version: '1.0.0' } },
      { id: '2', analysis: { version: '1.0.0' } },
    ]);
    expect(a).toBe(b);
  });
});

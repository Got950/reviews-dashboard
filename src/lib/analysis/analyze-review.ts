import Sentiment from 'sentiment';
import {
  ANALYSIS_METHOD,
  ANALYSIS_VERSION,
  ASPECT_TAXONOMY,
} from '@/lib/aspects/taxonomy';
import type {
  AnalysisRecord,
  AspectMention,
  ReviewRecord,
  SentimentLabel,
} from '@/lib/types/reviews';

const analyzer = new Sentiment();

function combinedText(r: Pick<ReviewRecord, 'text' | 'positiveText' | 'negativeText'>): string {
  return [r.positiveText, r.negativeText, r.text].filter(Boolean).join('\n');
}

function labelFromScore(score: number): SentimentLabel {
  if (score > 0) return 'positive';
  if (score < 0) return 'negative';
  return 'neutral';
}

function snippetAround(text: string, keyword: string, max = 140): string {
  const lower = text.toLowerCase();
  const idx = lower.indexOf(keyword.toLowerCase());
  if (idx < 0) {
    return text.length > max ? text.slice(0, max - 1) + '…' : text;
  }
  const start = Math.max(0, idx - 40);
  const end = Math.min(text.length, idx + keyword.length + 80);
  let snip = text.slice(start, end).trim();
  if (start > 0) snip = '…' + snip;
  if (end < text.length) snip = snip + '…';
  return snip.length > max ? snip.slice(0, max - 1) + '…' : snip;
}

/**
 * Aspect sentiment prefers local positive/negative hints in the matching sentence,
 * then falls back to overall review score. Pros/cons fields bias the aspect when present.
 */
function aspectSentiment(
  review: Pick<ReviewRecord, 'positiveText' | 'negativeText' | 'text'>,
  matchedKeyword: string,
  overall: SentimentLabel,
  def: (typeof ASPECT_TAXONOMY)[number]
): SentimentLabel {
  const pos = (review.positiveText ?? '').toLowerCase();
  const neg = (review.negativeText ?? '').toLowerCase();
  const kw = matchedKeyword.toLowerCase();

  const inPos = pos.includes(kw);
  const inNeg = neg.includes(kw);
  if (inPos && !inNeg) return 'positive';
  if (inNeg && !inPos) return 'negative';

  const hay = combinedText(review).toLowerCase();
  if (def.negativeHints.some((h) => hay.includes(h))) return 'negative';
  if (def.positiveHints.some((h) => hay.includes(h))) return 'positive';
  return overall;
}

export function analyzeReviewText(
  review: Pick<ReviewRecord, 'id' | 'text' | 'positiveText' | 'negativeText'>,
  analyzedAt = new Date().toISOString()
): AnalysisRecord {
  const text = combinedText(review).trim();
  if (!text) {
    return {
      reviewId: review.id,
      sentiment: 'neutral',
      sentimentScore: 0,
      confidence: 0,
      aspects: [],
      method: ANALYSIS_METHOD,
      version: ANALYSIS_VERSION,
      analyzedAt,
    };
  }

  const result = analyzer.analyze(text);
  const sentiment = labelFromScore(result.score);
  const magnitude = Math.min(1, Math.abs(result.score) / 5);
  const confidence = text.length < 12 ? 0.3 : 0.55 + magnitude * 0.35;

  const lower = text.toLowerCase();
  const aspects: AspectMention[] = [];

  for (const def of ASPECT_TAXONOMY) {
    const matched = def.keywords.find((k) => lower.includes(k.toLowerCase()));
    if (!matched) continue;
    aspects.push({
      aspect: def.id,
      sentiment: aspectSentiment(review, matched, sentiment, def),
      confidence: 0.6,
      snippet: snippetAround(text, matched),
    });
  }

  return {
    reviewId: review.id,
    sentiment,
    sentimentScore: result.score,
    confidence: +confidence.toFixed(2),
    aspects,
    method: ANALYSIS_METHOD,
    version: ANALYSIS_VERSION,
    analyzedAt,
  };
}

export function analyzeReviews(reviews: ReviewRecord[]): AnalysisRecord[] {
  const now = new Date().toISOString();
  return reviews.map((r) => analyzeReviewText(r, now));
}

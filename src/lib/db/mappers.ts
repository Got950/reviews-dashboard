import type {
  AnalysisRecord,
  AspectId,
  AspectMention,
  EnrichedReview,
  ReviewRecord,
  ReviewSource,
  SentimentLabel,
} from '@/lib/types/reviews';

export type ReviewRow = {
  id: string;
  property_id: string;
  source: string;
  source_review_id: string | null;
  source_url: string | null;
  review_date: string | Date | null;
  submitted_at: string | Date;
  text: string;
  positive_text: string | null;
  negative_text: string | null;
  language: string | null;
  rating: string | number | null;
  rating_scale_max: string | number;
  reviewer_name: string | null;
  ingested_at: string | Date;
  is_demo: boolean;
  property_reply_text?: string | null;
  property_reply_updated_at?: string | Date | null;
  raw: Record<string, unknown> | null;
};

export type SentimentRow = {
  review_id: string;
  sentiment: string;
  sentiment_score: string | number;
  confidence: string | number;
  method: string;
  version: string;
  analyzed_at: string | Date;
};

export type AspectRow = {
  review_id: string;
  aspect: string;
  sentiment: string;
  confidence: string | number;
  snippet: string;
};

function toIso(value: string | Date): string {
  if (value instanceof Date) return value.toISOString();
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toISOString();
}

function toDateOnly(value: string | Date | null): string {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function toNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export function mapReviewRow(row: ReviewRow): ReviewRecord {
  return {
    id: row.id,
    propertyId: row.property_id,
    source: row.source as ReviewSource,
    sourceReviewId: row.source_review_id,
    sourceUrl: row.source_url,
    reviewDate: toDateOnly(row.review_date) || toDateOnly(row.submitted_at),
    submittedAt: toIso(row.submitted_at),
    text: row.text,
    positiveText: row.positive_text,
    negativeText: row.negative_text,
    language: row.language,
    rating: toNumber(row.rating),
    ratingScaleMax: toNumber(row.rating_scale_max) ?? 10,
    reviewerName: row.reviewer_name,
    ingestedAt: toIso(row.ingested_at),
    isDemo: Boolean(row.is_demo),
    propertyReplyText: row.property_reply_text ?? null,
    propertyReplyUpdatedAt: row.property_reply_updated_at
      ? toIso(row.property_reply_updated_at)
      : null,
    raw: row.raw ?? undefined,
  };
}

export function mapAspectRow(row: AspectRow): AspectMention {
  return {
    aspect: row.aspect as AspectId,
    sentiment: row.sentiment as SentimentLabel,
    confidence: toNumber(row.confidence) ?? 0,
    snippet: row.snippet ?? '',
  };
}

export function mapAnalysis(
  sentiment: SentimentRow | undefined,
  aspects: AspectRow[]
): AnalysisRecord | null {
  if (!sentiment) return null;
  return {
    reviewId: sentiment.review_id,
    sentiment: sentiment.sentiment as SentimentLabel,
    sentimentScore: toNumber(sentiment.sentiment_score) ?? 0,
    confidence: toNumber(sentiment.confidence) ?? 0,
    aspects: aspects.map(mapAspectRow),
    method: sentiment.method,
    version: sentiment.version,
    analyzedAt: toIso(sentiment.analyzed_at),
  };
}

export function enrichReviews(
  reviews: ReviewRow[],
  sentiments: SentimentRow[],
  aspects: AspectRow[]
): EnrichedReview[] {
  const sentimentById = new Map(sentiments.map((s) => [s.review_id, s]));
  const aspectsById = new Map<string, AspectRow[]>();
  for (const a of aspects) {
    const list = aspectsById.get(a.review_id) ?? [];
    list.push(a);
    aspectsById.set(a.review_id, list);
  }

  return reviews.map((row) => {
    const review = mapReviewRow(row);
    return {
      ...review,
      analysis: mapAnalysis(sentimentById.get(row.id), aspectsById.get(row.id) ?? []),
    };
  });
}

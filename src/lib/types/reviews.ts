/** Shared domain types for Booking.com review insights. */

export type SentimentLabel = 'positive' | 'neutral' | 'negative';

export type AspectId =
  | 'cleanliness'
  | 'staff'
  | 'location'
  | 'room_comfort'
  | 'noise'
  | 'facilities'
  | 'food_breakfast'
  | 'value'
  | 'checkin'
  | 'wifi';

export type ReviewSource = 'Booking.com' | 'demo';

export type PropertyRecord = {
  id: string;
  slug: string;
  name: string;
  shortName: string;
  location: string;
  city: string;
  country: string;
  color: string;
  provisional: boolean;
  active: boolean;
};

export type ReviewRecord = {
  id: string;
  propertyId: string;
  source: ReviewSource;
  sourceReviewId: string | null;
  sourceUrl: string | null;
  reviewDate: string; // ISO date YYYY-MM-DD or ISO datetime
  submittedAt: string; // ISO datetime
  text: string;
  positiveText: string | null;
  negativeText: string | null;
  language: string | null;
  rating: number | null;
  ratingScaleMax: number;
  reviewerName: string | null;
  ingestedAt: string;
  isDemo: boolean;
  /** Property reply text when supplied by the authorised provider (may be null). */
  propertyReplyText?: string | null;
  propertyReplyUpdatedAt?: string | null;
  raw?: Record<string, unknown>;
};

export type AspectMention = {
  aspect: AspectId;
  sentiment: SentimentLabel;
  confidence: number;
  snippet: string;
};

export type AnalysisRecord = {
  reviewId: string;
  sentiment: SentimentLabel;
  sentimentScore: number;
  confidence: number;
  aspects: AspectMention[];
  method: string;
  version: string;
  analyzedAt: string;
};

export type EnrichedReview = ReviewRecord & {
  analysis: AnalysisRecord | null;
};

export type ImportReport = {
  imported: number;
  skipped: number;
  duplicates: number;
  failed: number;
  errors: { row: number; message: string }[];
  /** Present for sync upserts — reviews matched by source id and rewritten. */
  updated?: number;
};

export type DashboardFilters = {
  propertyId: string; // 'all' or property id
  dateFrom: string;
  dateTo: string;
  sentiment: 'all' | SentimentLabel;
  minRating: number;
  maxRating: number;
  aspect: 'all' | AspectId;
  search: string;
};

export type SortKey = 'date' | 'rating' | 'sentiment' | 'property';
export type SortDir = 'asc' | 'desc';

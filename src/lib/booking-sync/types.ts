import type { ReviewRecord } from '@/lib/types/reviews';

/** Exactly the four Azzurro properties — hard allowlist for collection. */
export const ALLOWED_PROPERTY_IDS = [
  'azzurro-potts-point',
  'azzurro-central-sydney',
  'azzurro-darling-harbour',
  'azzurro-olympic-paddington',
] as const;

export type AllowedPropertyId = (typeof ALLOWED_PROPERTY_IDS)[number];

export type BookingProviderName = 'disabled' | 'connectivity';

export type SyncTrigger = 'manual' | 'scheduled' | 'startup';

export type SyncRunStatus = 'running' | 'success' | 'partial' | 'failed' | 'skipped';

export type SyncPropertyConfig = {
  id: AllowedPropertyId;
  name: string;
  active: boolean;
  bookingPropertyId: string | null;
  bookingUrl: string | null;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  lastSyncError: string | null;
};

/** Fields actually supplied by an authorised provider after validation. */
export type ProviderReview = {
  sourceReviewId: string;
  bookingPropertyId: string;
  reviewerName: string | null;
  createdAt: string;
  lastChangedAt: string | null;
  rating: number | null;
  ratingScaleMax: number;
  positiveText: string | null;
  negativeText: string | null;
  headline: string | null;
  language: string | null;
  sourceUrl: string | null;
  /** Present only when the documented review payload includes a reply object. */
  propertyReplyText: string | null;
  propertyReplyUpdatedAt: string | null;
  raw: Record<string, unknown>;
};

export type FetchReviewsPage = {
  reviews: ProviderReview[];
  nextPageUrl: string | null;
};

export type FetchReviewsInput = {
  bookingPropertyId: string;
  fromDate?: string | null;
  nextPageUrl?: string | null;
  limit?: number;
};

/** Documented GET /properties/{id}/score category entry. */
export type ProviderScoreCategory = {
  score: number | null;
  reviewCount: number | null;
};

export type ProviderPropertyScores = {
  bookingPropertyId: string;
  reviewScore: number | null;
  reviewCount: number | null;
  categories: Record<string, ProviderScoreCategory>;
  raw: Record<string, unknown>;
};

export type PostReplyInput = {
  bookingPropertyId: string;
  sourceReviewId: string;
  reply: string;
};

export type PostReplyResult = {
  ok: boolean;
  ruid: string | null;
  errors: unknown[];
  warnings: unknown[];
};

export interface BookingReviewProvider {
  readonly name: BookingProviderName;
  isLiveEnabled(): boolean;
  /** Authenticate and confirm Review API credentials before collection. */
  verifyCredentials(): Promise<void>;
  fetchReviewsPage(input: FetchReviewsInput): Promise<FetchReviewsPage>;
  fetchPropertyScores(bookingPropertyId: string): Promise<ProviderPropertyScores>;
  postReviewReply(input: PostReplyInput): Promise<PostReplyResult>;
}

export type PropertyScoreSnapshot = {
  id: number;
  propertyId: string;
  bookingPropertyId: string;
  reviewScore: number | null;
  reviewCount: number | null;
  categoryScores: Record<string, ProviderScoreCategory>;
  fetchedAt: string;
};

export type OfficialScoreView = {
  propertyId: string;
  propertyName: string;
  shortName?: string;
  color?: string;
  bookingPropertyId: string | null;
  current: PropertyScoreSnapshot | null;
  history: PropertyScoreSnapshot[];
  lastScoreSyncAt: string | null;
  lastScoreSyncStatus: string | null;
  lastScoreSyncError: string | null;
};

export type ReviewReplyRecord = {
  id: number;
  reviewId: string;
  propertyId: string;
  sourceReviewId: string;
  bookingPropertyId: string;
  replyText: string;
  status: 'pending' | 'submitted' | 'failed';
  submittedBy: string | null;
  providerRuid: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
};

export type PropertySyncResult = {
  propertyId: string;
  propertyName: string;
  bookingPropertyId: string | null;
  status: 'success' | 'skipped' | 'failed';
  fetched: number;
  imported: number;
  updated: number;
  duplicates: number;
  skipped: number;
  failed: number;
  error: string | null;
};

export type SyncBatchReport = {
  imported: number;
  updated: number;
  duplicates: number;
  skipped: number;
  failed: number;
  errors: { row: number; message: string }[];
  records: ReviewRecord[];
};

export type SyncRunSummary = {
  id: number | null;
  trigger: SyncTrigger;
  status: SyncRunStatus;
  provider: BookingProviderName;
  startedAt: string;
  finishedAt: string | null;
  nextScheduledAt: string | null;
  propertiesTargeted: number;
  reviewsFetched: number;
  reviewsImported: number;
  reviewsUpdated: number;
  reviewsDuplicates: number;
  reviewsSkipped: number;
  reviewsFailed: number;
  errorMessage: string | null;
  propertyResults: PropertySyncResult[];
};

export type SyncStatusSnapshot = {
  enabled: boolean;
  provider: BookingProviderName;
  providerLive: boolean;
  intervalMinutes: number;
  lastSuccessfulSyncAt: string | null;
  nextScheduledSyncAt: string | null;
  running: boolean;
  totals: {
    collected: number;
    duplicatesSkipped: number;
    updated: number;
    failedAttempts: number;
  };
  lastError: string | null;
  lastRun: SyncRunSummary | null;
  properties: SyncPropertyConfig[];
  missingCredentials: string[];
  notes: string[];
  /** Persisted dashboard data-source mode (PostgreSQL app_meta). */
  dataSource: {
    mode: 'demo' | 'live';
    connectionStatus:
      | 'none'
      | 'connected'
      | 'partial'
      | 'connection_error'
      | 'sync_delayed';
    sourceLabel: string;
    partial: boolean;
    lastError: string | null;
    coverage: {
      propertyId: string;
      propertyName: string;
      hasGenuineReviews: boolean;
      hasOfficialScores: boolean;
      lastSyncStatus: string | null;
      lastSyncAt: string | null;
      lastSyncError: string | null;
    }[];
  };
};

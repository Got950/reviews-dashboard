import type {
  BookingReviewProvider,
  FetchReviewsPage,
  PostReplyResult,
  ProviderPropertyScores,
} from '@/lib/booking-sync/types';

/**
 * Default provider. Live collection is intentionally disabled until an
 * authorised Booking.com Connectivity (or equivalent) credential set is configured.
 */
export class DisabledBookingProvider implements BookingReviewProvider {
  readonly name = 'disabled' as const;

  isLiveEnabled(): boolean {
    return false;
  }

  private disabled(): never {
    throw new Error(
      'Booking sync provider is disabled. Set BOOKING_PROVIDER=connectivity and supply authorised credentials to enable live collection.'
    );
  }

  async verifyCredentials(): Promise<void> {
    this.disabled();
  }

  async fetchReviewsPage(): Promise<FetchReviewsPage> {
    this.disabled();
  }

  async fetchPropertyScores(): Promise<ProviderPropertyScores> {
    this.disabled();
  }

  async postReviewReply(): Promise<PostReplyResult> {
    this.disabled();
  }
}

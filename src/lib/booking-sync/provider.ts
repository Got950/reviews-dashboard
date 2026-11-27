import {
  loadBookingSyncConfig,
  type BookingSyncEnvConfig,
} from '@/lib/booking-sync/config';
import { ConnectivityBookingProvider } from '@/lib/booking-sync/providers/connectivity';
import { DisabledBookingProvider } from '@/lib/booking-sync/providers/disabled';
import type { BookingReviewProvider } from '@/lib/booking-sync/types';

export function createBookingProvider(
  cfg: BookingSyncEnvConfig = loadBookingSyncConfig()
): BookingReviewProvider {
  if (cfg.provider === 'connectivity') {
    return new ConnectivityBookingProvider(cfg);
  }
  return new DisabledBookingProvider();
}

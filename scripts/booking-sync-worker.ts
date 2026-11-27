/**
 * Background Booking.com review collection worker.
 *
 * Runs as a long-lived Node process (not an in-memory Next.js timer).
 * Compatible with Docker Compose as a separate service.
 *
 * Usage:
 *   pnpm booking-sync:worker
 *
 * Live collection stays skipped until BOOKING_SYNC_ENABLED=true and
 * authorised Connectivity credentials + property IDs are configured.
 */

import { existsSync, readFileSync } from 'fs';
import path from 'path';

function loadEnvFiles(root: string) {
  for (const name of ['.env.local', '.env']) {
    const file = path.join(root, name);
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = value;
    }
  }
}

loadEnvFiles(path.join(__dirname, '..'));

async function main() {
  const { loadBookingSyncConfig } = await import('../src/lib/booking-sync/config');
  const { runBookingSync } = await import('../src/lib/booking-sync/sync');
  const { closePool } = await import('../src/lib/db/pool');

  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error('DATABASE_URL is required');
  }

  const cfg = loadBookingSyncConfig();
  const intervalMs = cfg.intervalMinutes * 60_000;

  console.log(
    `[booking-sync] worker started · enabled=${cfg.enabled} · provider=${cfg.provider} · interval=${cfg.intervalMinutes}m`
  );

  let tickInFlight = false;

  const tick = async (trigger: 'startup' | 'scheduled') => {
    if (tickInFlight) {
      console.log(`[booking-sync] skip ${trigger}: previous tick still in flight`);
      return;
    }
    tickInFlight = true;
    try {
      const result = await runBookingSync(trigger);
      if (!result.ok) {
        console.warn(`[booking-sync] ${trigger}: ${result.error}`);
        return;
      }
      const s = result.summary;
      console.log(
        `[booking-sync] ${trigger}: status=${s.status} imported=${s.reviewsImported} updated=${s.reviewsUpdated} duplicates=${s.reviewsDuplicates} failed=${s.reviewsFailed}`
      );
      if (s.errorMessage) {
        console.warn(`[booking-sync] message: ${s.errorMessage}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'unknown error';
      console.error(`[booking-sync] ${trigger} failed: ${msg}`);
    } finally {
      tickInFlight = false;
    }
  };

  const shutdown = async (signal: string) => {
    console.log(`[booking-sync] shutting down (${signal})`);
    clearInterval(timer);
    await closePool().catch(() => undefined);
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await tick('startup');
  const timer = setInterval(() => void tick('scheduled'), intervalMs);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

/**
 * Ingest structured booking_output hotel folder reviews.json files into the
 * offline demo corpus and optionally reseed PostgreSQL.
 *
 *   pnpm exec tsx scripts/ingest-booking-output.ts --seed
 *   pnpm exec tsx scripts/ingest-booking-output.ts --root "C:/path/to/booking_output" --seed
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { parseJsonPayload } from '../src/lib/data/import-parse';
import type { ReviewRecord } from '../src/lib/types/reviews';

const FOLDER_TO_PROPERTY: Record<string, string> = {
  azzurro_potts_point: 'azzurro-potts-point',
  azzurro_central_sydney: 'azzurro-central-sydney',
  azzurro_darling_harbour: 'azzurro-darling-harbour',
  olympic_hotel_paddington: 'azzurro-olympic-paddington',
};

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

function parseArgs(argv: string[]) {
  let root =
    process.env.BOOKING_OUTPUT_ROOT ||
    path.resolve('booking_output');
  let seed = false;
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--seed') seed = true;
    else if (argv[i] === '--root') root = argv[++i];
  }
  return { root, seed };
}

async function main() {
  const { root: bookingRoot, seed } = parseArgs(process.argv);
  if (!existsSync(bookingRoot)) {
    throw new Error(`Folder not found: ${bookingRoot}`);
  }

  const outPath = path.resolve('src/data/demo-booking-reviews.json');
  let existing: { reviews?: ReviewRecord[] } = { reviews: [] };
  try {
    existing = JSON.parse(readFileSync(outPath, 'utf8'));
  } catch {
    /* fresh */
  }

  let next: ReviewRecord[] = Array.isArray(existing.reviews) ? [...existing.reviews] : [];
  const folders = readdirSync(bookingRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  for (const folder of folders) {
    const propertyId = FOLDER_TO_PROPERTY[folder];
    if (!propertyId) {
      console.warn('Skip unknown folder', folder);
      continue;
    }
    const jsonPath = path.join(bookingRoot, folder, 'reviews.json');
    if (!existsSync(jsonPath)) {
      console.warn('No reviews.json in', folder);
      continue;
    }
    const raw = readFileSync(jsonPath, 'utf8').trim();
    if (!raw || raw === '[]') {
      console.warn(`Empty dump for ${folder} — leaving existing rows`);
      continue;
    }
    const dump = JSON.parse(raw);
    const parsed = parseJsonPayload(dump, {
      defaultPropertyId: propertyId,
      forceDemo: true,
    });
    const valid = parsed.reviews.filter((r) => r.propertyId === propertyId);
    console.log(
      `${folder}: parsed ${valid.length}/${Array.isArray(dump) ? dump.length : '?'} (errors ${parsed.errors.length})`
    );
    if (parsed.errors.length) {
      console.log('  sample errors', parsed.errors.slice(0, 3));
    }
    if (!valid.length) continue;

    const before = next.filter((r) => r.propertyId === propertyId).length;
    next = next.filter((r) => r.propertyId !== propertyId);
    next.push(...valid);
    console.log(`  replaced ${before} → ${valid.length}`);
  }

  next.sort(
    (a, b) =>
      String(b.reviewDate).localeCompare(String(a.reviewDate)) || a.id.localeCompare(b.id)
  );

  const propertyIds = [...new Set(next.map((r) => r.propertyId))];
  const bundle = {
    meta: {
      label: 'DEMO — manually scraped',
      warning:
        'Current data was scraped manually with scraper_reviews.py into booking_output/. Use the Booking.com Connectivity API for LIVE authorised data.',
      source: 'manual-scrape',
      generatedAt: new Date().toISOString(),
      propertyCount: propertyIds.length,
      reviewCount: next.length,
    },
    reviews: next,
  };

  writeFileSync(outPath, `${JSON.stringify(bundle)}\n`, 'utf8');
  console.log(`Wrote ${next.length} reviews → ${outPath}`);
  console.log(
    'By property:',
    Object.fromEntries(
      propertyIds.map((id) => [id, next.filter((r) => r.propertyId === id).length])
    )
  );

  if (seed) {
    loadEnvFiles(path.resolve('.'));
    if (!process.env.DATABASE_URL?.trim()) {
      throw new Error('DATABASE_URL missing — corpus file updated but DB not reseeded.');
    }
    console.log('Reseeding PostgreSQL (large corpora can take several minutes)…');
    const result = spawnSync('pnpm', ['db:seed'], {
      cwd: path.resolve('.'),
      stdio: 'inherit',
      shell: true,
      env: process.env,
    });
    if (result.status !== 0) {
      throw new Error(`db:seed failed with status ${result.status}`);
    }
    console.log('Done. Hard-refresh Overview / Comparison / Explorer / Insights.');
  } else {
    console.log('Corpus file updated. Re-run with --seed to load into Postgres.');
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

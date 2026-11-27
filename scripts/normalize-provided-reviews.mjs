/**
 * Rebuild the offline demo corpus from operator-supplied page-card JSON dumps.
 * For each property: deletes that property's old demo rows, then inserts the new ones.
 * Optional --seed wipes PostgreSQL demo data and reloads so dashboards show the new corpus.
 *
 * Usage:
 *   node scripts/normalize-provided-reviews.mjs \
 *     --property azzurro-potts-point \
 *     --in path/to/dump.json \
 *     [--seed]
 *
 *   # Multiple hotels in one go (each pair replaces that property only):
 *   node scripts/normalize-provided-reviews.mjs \
 *     --set azzurro-potts-point=./potts.json \
 *     --set azzurro-central-sydney=./central.json \
 *     --seed
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const MONTHS = {
  january: 0,
  february: 1,
  march: 2,
  april: 3,
  may: 4,
  june: 5,
  july: 6,
  august: 7,
  september: 8,
  october: 9,
  november: 10,
  december: 11,
};

const KNOWN_PROPERTIES = new Set([
  'azzurro-potts-point',
  'azzurro-central-sydney',
  'azzurro-darling-harbour',
  'azzurro-olympic-paddington',
]);

function parseArgs(argv) {
  const out = { property: null, in: null, seed: false, sets: [] };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--seed') out.seed = true;
    else if (a === '--property') out.property = argv[++i];
    else if (a === '--in') out.in = argv[++i];
    else if (a === '--set') {
      const raw = argv[++i] ?? '';
      const eq = raw.indexOf('=');
      if (eq <= 0) {
        console.error(`Invalid --set value: ${raw} (expected propertyId=path.json)`);
        process.exit(1);
      }
      out.sets.push({ property: raw.slice(0, eq), in: raw.slice(eq + 1) });
    }
  }
  if (out.property && out.in) {
    out.sets.unshift({ property: out.property, in: out.in });
  }
  return out;
}

function parseReviewedDate(line) {
  const m = line.match(/^Reviewed:\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})\s*$/i);
  if (!m) return null;
  const day = Number(m[1]);
  const month = MONTHS[m[2].toLowerCase()];
  const year = Number(m[3]);
  if (month == null || !day || !year) return null;
  const d = new Date(Date.UTC(year, month, day, 10, 0, 0));
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

function cleanBodyLines(lines) {
  const stop = new Set([
    'helpful',
    'not helpful',
    'continue reading',
    'show more',
    'show less',
  ]);
  const out = [];
  for (const raw of lines) {
    const line = raw.replace(/\u00a0/g, ' ').trim();
    if (!line) continue;
    const lower = line.toLowerCase();
    if (stop.has(lower)) continue;
    if (/^\d+\s+people?\s+found this review helpful\.?$/i.test(line)) continue;
    if (/^property response:/i.test(line)) break;
    out.push(line);
  }
  return out;
}

function parseReviewCard(reviewText, propertyId, index) {
  const lines = String(reviewText || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\u00a0/g, ' ').trim())
    .filter(Boolean);

  let reviewedIdx = -1;
  let reviewedAt = null;
  for (let i = 0; i < lines.length; i++) {
    const d = parseReviewedDate(lines[i]);
    if (d) {
      reviewedIdx = i;
      reviewedAt = d;
      break;
    }
  }
  if (reviewedIdx < 0 || !reviewedAt) return null;

  let reviewerName = lines[0] || null;
  if (
    reviewerName &&
    reviewerName.length <= 2 &&
    lines[1] &&
    /^[A-Za-z][A-Za-z .'-]{1,40}$/.test(lines[1]) &&
    !/^Reviewed:/i.test(lines[1])
  ) {
    reviewerName = lines[1];
  }
  const afterReview = lines.slice(reviewedIdx + 1);
  const title = afterReview[0] || '';

  let score = null;
  let bodyStart = 0;
  for (let i = 0; i < afterReview.length; i++) {
    const scored = afterReview[i].match(/^Scored\s+(\d+(?:\.\d+)?)\s*$/i);
    if (scored) {
      score = Number(scored[1]);
      bodyStart = i + 1;
      if (afterReview[bodyStart] && /^(\d+(?:\.\d+)?)$/.test(afterReview[bodyStart])) {
        bodyStart += 1;
      }
      break;
    }
  }

  const body = cleanBodyLines(afterReview.slice(bodyStart));
  let positiveText = null;
  let negativeText = null;
  if (body.length >= 2) {
    positiveText = body[0];
    negativeText = body.slice(1).join('\n');
  } else if (body.length === 1) {
    positiveText = body[0];
  }

  const textParts = [title, ...body].filter(Boolean);
  const text = textParts.join('\n').trim();
  if (!text) return null;

  const iso = reviewedAt.toISOString();
  const id = `demo-${propertyId}-${iso.slice(0, 10)}-${String(index + 1).padStart(3, '0')}`;

  return {
    id,
    propertyId,
    source: 'Booking.com',
    sourceReviewId: null,
    sourceUrl: null,
    reviewDate: iso.slice(0, 10),
    submittedAt: iso,
    text,
    positiveText,
    negativeText,
    language: 'en',
    rating: score,
    ratingScaleMax: 10,
    reviewerName,
    ingestedAt: new Date().toISOString(),
    isDemo: true,
  };
}

function extractFromDump(dump, propertyId) {
  const cards = dump.filter((r) => r && r.test_id === 'review-card');
  const reviews = [];
  const errors = [];
  cards.forEach((row, idx) => {
    const parsed = parseReviewCard(row.review_text, propertyId, idx);
    if (!parsed) {
      errors.push({ index: idx, message: 'Could not parse review-card blob' });
      return;
    }
    reviews.push(parsed);
  });
  return { reviews, errors, cardCount: cards.length };
}

function loadEnvFiles(root) {
  for (const name of ['.env.local', '.env']) {
    const file = resolve(root, name);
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

function main() {
  const args = parseArgs(process.argv);
  if (!args.sets.length) {
    console.error(
      'Usage: node scripts/normalize-provided-reviews.mjs --property <id> --in <dump.json> [--seed]\n' +
        '   or: node scripts/normalize-provided-reviews.mjs --set <id>=<dump.json> [--set ...] [--seed]'
    );
    process.exit(1);
  }

  const outPath = resolve('src/data/demo-booking-reviews.json');
  let existing = { meta: {}, reviews: [] };
  try {
    existing = JSON.parse(readFileSync(outPath, 'utf8'));
  } catch {
    /* fresh */
  }

  let nextReviews = Array.isArray(existing.reviews) ? [...existing.reviews] : [];
  const summary = [];

  for (const entry of args.sets) {
    if (!KNOWN_PROPERTIES.has(entry.property)) {
      console.error(`Unknown property id: ${entry.property}`);
      console.error(`Known: ${[...KNOWN_PROPERTIES].join(', ')}`);
      process.exit(1);
    }
    const dumpPath = resolve(entry.in);
    if (!existsSync(dumpPath)) {
      console.error(`File not found: ${dumpPath}`);
      process.exit(1);
    }
    const dump = JSON.parse(readFileSync(dumpPath, 'utf8'));
    if (!Array.isArray(dump)) {
      console.error(`Expected a JSON array: ${dumpPath}`);
      process.exit(1);
    }

    const before = nextReviews.filter((r) => r.propertyId === entry.property).length;
    const { reviews, errors, cardCount } = extractFromDump(dump, entry.property);
    if (!reviews.length) {
      console.error(`No valid review-cards parsed for ${entry.property} (${cardCount} cards).`);
      process.exit(1);
    }
    if (errors.length) console.warn(`Parse warnings for ${entry.property}:`, errors);

    // Delete old rows for this property, then insert the new dump.
    nextReviews = nextReviews.filter((r) => r.propertyId !== entry.property);
    nextReviews.push(...reviews);
    summary.push({
      property: entry.property,
      removed: before,
      added: reviews.length,
      cards: cardCount,
    });
    console.log(
      `${entry.property}: removed ${before} old → added ${reviews.length}/${cardCount} review-cards`
    );
  }

  nextReviews.sort(
    (a, b) =>
      String(b.reviewDate).localeCompare(String(a.reviewDate)) || a.id.localeCompare(b.id)
  );

  const propertyIds = [...new Set(nextReviews.map((r) => r.propertyId))];
  const bundle = {
    meta: {
      label: 'DEMO — provided guest reviews (offline)',
      warning:
        'Corpus built from operator-provided review dumps for demonstration. Not Booking.com API sync / LIVE authorised data. Do not treat as official Booking.com statistics.',
      source: 'provided-offline',
      generatedAt: new Date().toISOString(),
      propertyCount: propertyIds.length,
      reviewCount: nextReviews.length,
    },
    reviews: nextReviews,
  };

  writeFileSync(outPath, `${JSON.stringify(bundle, null, 2)}\n`, 'utf8');
  console.log(`Wrote ${nextReviews.length} reviews → ${outPath}`);
  console.log('Per property:', Object.fromEntries(
    propertyIds.map((id) => [id, nextReviews.filter((r) => r.propertyId === id).length])
  ));

  if (args.seed) {
    loadEnvFiles(resolve('.'));
    if (!process.env.DATABASE_URL?.trim()) {
      console.error('DATABASE_URL missing — corpus file updated but DB not reseeded.');
      process.exit(1);
    }
    console.log('Reseeding PostgreSQL (deletes previous demo rows, reloads corpus)…');
    const result = spawnSync('pnpm', ['db:seed'], {
      cwd: resolve('.'),
      stdio: 'inherit',
      shell: true,
      env: process.env,
    });
    if (result.status !== 0) {
      console.error('db:seed failed');
      process.exit(result.status ?? 1);
    }
    console.log('Done — hard-refresh the app; Overview / Comparison / Explorer / Insights will show the new numbers.');
  } else {
    console.log('Corpus file updated. Run with --seed (or pnpm db:seed) to replace DB data for the dashboards.');
  }

  return summary;
}

main();

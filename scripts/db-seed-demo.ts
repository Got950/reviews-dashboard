/**
 * Seed the offline DEMO review corpus into PostgreSQL.
 * Uses the same analysis pipeline as the application.
 */
import { readFileSync, existsSync } from 'fs';
import path from 'path';
import { resetToDemo, closePool } from '../src/lib/db/seed-entry';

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

async function main() {
  loadEnvFiles(path.join(__dirname, '..'));
  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error('DATABASE_URL is required. Set it in .env.local');
  }
  const result = await resetToDemo();
  console.log(
    `Seeded ${result.reviewCount} DEMO reviews (${result.meta.sourceLabel}).`
  );
  await closePool();
}

main().catch(async (err) => {
  console.error(err);
  try {
    await closePool();
  } catch {
    // ignore
  }
  process.exit(1);
});

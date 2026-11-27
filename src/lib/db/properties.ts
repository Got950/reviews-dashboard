import { query } from '@/lib/db/pool';
import type { PropertyConfig } from '@/data/properties';
import { PROPERTIES as PROPERTY_SEED } from '@/data/properties';

export type PropertyRow = {
  id: string;
  slug: string;
  name: string;
  short_name: string;
  location: string | null;
  city: string | null;
  country: string | null;
  color: string | null;
  provisional: boolean;
  active: boolean;
};

export function mapPropertyRow(row: PropertyRow): PropertyConfig {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    shortName: row.short_name,
    location: row.location ?? '',
    city: row.city ?? '',
    country: row.country ?? '',
    color: row.color ?? '#6366f1',
    provisional: Boolean(row.provisional),
    active: Boolean(row.active),
  };
}

/** Authoritative property list from PostgreSQL. */
export async function listActiveProperties(): Promise<PropertyConfig[]> {
  const { rows } = await query<PropertyRow>(
    `SELECT id, slug, name, short_name, location, city, country, color, provisional, active
     FROM properties
     WHERE active = true
     ORDER BY name ASC`
  );
  if (rows.length > 0) return rows.map(mapPropertyRow);

  // Fallback only if the table is empty (misconfigured DB) — seed definition, not a second source of truth.
  return PROPERTY_SEED.filter((p) => p.active);
}

export async function listAllProperties(): Promise<PropertyConfig[]> {
  const { rows } = await query<PropertyRow>(
    `SELECT id, slug, name, short_name, location, city, country, color, provisional, active
     FROM properties
     ORDER BY name ASC`
  );
  return rows.map(mapPropertyRow);
}

export async function getPropertyById(id: string): Promise<PropertyConfig | null> {
  const { rows } = await query<PropertyRow>(
    `SELECT id, slug, name, short_name, location, city, country, color, provisional, active
     FROM properties WHERE id = $1 LIMIT 1`,
    [id]
  );
  return rows[0] ? mapPropertyRow(rows[0]) : null;
}

export async function assertKnownPropertyIds(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { rows } = await query<{ id: string }>(
    `SELECT id FROM properties WHERE id = ANY($1::text[])`,
    [ids]
  );
  return new Set(rows.map((r) => r.id));
}

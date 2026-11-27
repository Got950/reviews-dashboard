/**
 * Property seed / UI constants for Azzurro Hotels.
 *
 * Authoritative runtime records live in PostgreSQL (`properties` table),
 * read via `src/lib/db/properties.ts`. This module is the seed definition
 * (kept in sync with `db/migrations/002_seed_properties.sql`) and a
 * client-safe fallback for colours/labels when the API has not responded yet.
 *
 * Do not invent new property IDs here without a matching DB migration.
 * Names are provisional until confirmed against the assignment brief
 * and authorised Booking.com property records.
 */

export type PropertyConfig = {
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

export const PROPERTIES: PropertyConfig[] = [
  {
    id: 'azzurro-potts-point',
    slug: 'potts-point',
    name: 'Azzurro Potts Point',
    shortName: 'Potts Point',
    location: 'Potts Point',
    city: 'Sydney',
    country: 'Australia',
    color: '#6366f1',
    provisional: true,
    active: true,
  },
  {
    id: 'azzurro-central-sydney',
    slug: 'central-sydney',
    name: 'Azzurro Central Sydney',
    shortName: 'Central Sydney',
    location: 'Central Sydney',
    city: 'Sydney',
    country: 'Australia',
    color: '#38bdf8',
    provisional: true,
    active: true,
  },
  {
    id: 'azzurro-darling-harbour',
    slug: 'darling-harbour',
    name: 'Azzurro Darling Harbour',
    shortName: 'Darling Harbour',
    location: 'Darling Harbour',
    city: 'Sydney',
    country: 'Australia',
    color: '#34d399',
    provisional: true,
    active: true,
  },
  {
    id: 'azzurro-olympic-paddington',
    slug: 'olympic-hotel-paddington',
    name: 'Olympic Hotel Paddington',
    shortName: 'Olympic Paddington',
    location: 'Paddington',
    city: 'Sydney',
    country: 'Australia',
    color: '#f59e0b',
    provisional: true,
    active: true,
  },
];

export const PROPERTY_BY_ID = Object.fromEntries(
  PROPERTIES.map((p) => [p.id, p])
) as Record<string, PropertyConfig>;

export const PROPERTY_BY_SLUG = Object.fromEntries(
  PROPERTIES.map((p) => [p.slug, p])
) as Record<string, PropertyConfig>;

export function getProperty(idOrSlug: string): PropertyConfig | undefined {
  return PROPERTY_BY_ID[idOrSlug] ?? PROPERTY_BY_SLUG[idOrSlug];
}

export function getActiveProperties(): PropertyConfig[] {
  return PROPERTIES.filter((p) => p.active);
}

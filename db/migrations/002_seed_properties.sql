-- Seed the four provisional Azzurro properties (plan.md §3.1)

INSERT INTO properties (id, slug, name, short_name, location, city, country, color, provisional, active)
VALUES
  (
    'azzurro-potts-point',
    'potts-point',
    'Azzurro Potts Point',
    'Potts Point',
    'Potts Point',
    'Sydney',
    'Australia',
    '#6366f1',
    true,
    true
  ),
  (
    'azzurro-central-sydney',
    'central-sydney',
    'Azzurro Central Sydney',
    'Central Sydney',
    'Central Sydney',
    'Sydney',
    'Australia',
    '#38bdf8',
    true,
    true
  ),
  (
    'azzurro-darling-harbour',
    'darling-harbour',
    'Azzurro Darling Harbour',
    'Darling Harbour',
    'Darling Harbour',
    'Sydney',
    'Australia',
    '#34d399',
    true,
    true
  ),
  (
    'azzurro-olympic-paddington',
    'olympic-hotel-paddington',
    'Olympic Hotel Paddington',
    'Olympic Paddington',
    'Paddington',
    'Sydney',
    'Australia',
    '#f59e0b',
    true,
    true
  )
ON CONFLICT (id) DO UPDATE SET
  slug = EXCLUDED.slug,
  name = EXCLUDED.name,
  short_name = EXCLUDED.short_name,
  location = EXCLUDED.location,
  city = EXCLUDED.city,
  country = EXCLUDED.country,
  color = EXCLUDED.color,
  provisional = EXCLUDED.provisional,
  active = EXCLUDED.active;

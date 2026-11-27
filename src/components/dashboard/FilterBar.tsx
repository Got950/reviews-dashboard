'use client';

import { ASPECT_TAXONOMY } from '@/lib/aspects/taxonomy';
import type { DashboardFilters } from '@/lib/types/reviews';
import type { PropertyConfig } from '@/data/properties';

type Props = {
  filters: DashboardFilters;
  properties: PropertyConfig[];
  onChange: (patch: Partial<DashboardFilters>) => void;
  onReset: () => void;
  showSearch?: boolean;
};

export default function FilterBar({
  filters,
  properties,
  onChange,
  onReset,
  showSearch = true,
}: Props) {
  return (
    <section className="azzurro-card p-4">
      <div
        className={`grid gap-3 sm:grid-cols-2 ${
          showSearch ? 'lg:grid-cols-3 xl:grid-cols-7' : 'lg:grid-cols-3 xl:grid-cols-6'
        }`}
      >
        <label className="text-sm">
          <span className="azzurro-label">Property</span>
          <select
            className="azzurro-input"
            value={filters.propertyId}
            onChange={(e) => onChange({ propertyId: e.target.value })}
          >
            <option value="all">All properties</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.shortName}
              </option>
            ))}
          </select>
        </label>

        <label className="text-sm">
          <span className="azzurro-label">From</span>
          <input
            type="date"
            className="azzurro-input"
            value={filters.dateFrom}
            onChange={(e) => onChange({ dateFrom: e.target.value })}
          />
        </label>

        <label className="text-sm">
          <span className="azzurro-label">To</span>
          <input
            type="date"
            className="azzurro-input"
            value={filters.dateTo}
            onChange={(e) => onChange({ dateTo: e.target.value })}
          />
        </label>

        <label className="text-sm">
          <span className="azzurro-label">Sentiment</span>
          <select
            className="azzurro-input"
            value={filters.sentiment}
            onChange={(e) => onChange({ sentiment: e.target.value as DashboardFilters['sentiment'] })}
          >
            <option value="all">All</option>
            <option value="positive">Positive</option>
            <option value="neutral">Neutral</option>
            <option value="negative">Negative</option>
          </select>
        </label>

        <label className="text-sm">
          <span className="azzurro-label">Min rating</span>
          <select
            className="azzurro-input"
            value={String(filters.minRating)}
            onChange={(e) => onChange({ minRating: Number(e.target.value) })}
          >
            <option value="0">All</option>
            {[9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {n}+
              </option>
            ))}
          </select>
        </label>

        <label className="text-sm">
          <span className="azzurro-label">Aspect</span>
          <select
            className="azzurro-input"
            value={filters.aspect}
            onChange={(e) => onChange({ aspect: e.target.value as DashboardFilters['aspect'] })}
          >
            <option value="all">All aspects</option>
            {ASPECT_TAXONOMY.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </label>

        {showSearch ? (
          <label className="text-sm">
            <span className="azzurro-label">Search</span>
            <input
              className="azzurro-input"
              placeholder="Search review text…"
              value={filters.search}
              onChange={(e) => onChange({ search: e.target.value })}
            />
          </label>
        ) : null}
      </div>

      <div className="mt-3 flex justify-end">
        <button type="button" onClick={onReset} className="vc-btn vc-btn-secondary vc-btn-sm">
          Reset filters
        </button>
      </div>
    </section>
  );
}

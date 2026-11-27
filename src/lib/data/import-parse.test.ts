import { describe, expect, it } from 'vitest';
import { parseCsv, parseJsonPayload, guessPropertyIdFromFilename } from './import-parse';

describe('import-parse', () => {
  it('parses JSON array with property mapping', () => {
    const result = parseJsonPayload([
      {
        id: 'r1',
        propertyId: 'azzurro-potts-point',
        reviewDate: '2024-06-01',
        text: 'Great stay',
        rating: 9,
      },
    ]);
    expect(result.errors).toHaveLength(0);
    expect(result.reviews).toHaveLength(1);
    expect(result.reviews[0].propertyId).toBe('azzurro-potts-point');
    expect(result.reviews[0].isDemo).toBe(false);
    expect(result.format).toBe('structured');
  });

  it('rejects unknown property ids', () => {
    const result = parseJsonPayload([
      {
        id: 'r1',
        propertyId: 'unknown-hotel',
        reviewDate: '2024-06-01',
        text: 'Hello',
      },
    ]);
    expect(result.reviews).toHaveLength(0);
    expect(result.errors[0]?.message).toMatch(/property/i);
  });

  it('uses defaultPropertyId when row omits property', () => {
    const result = parseJsonPayload(
      [
        {
          id: 'r1',
          reviewDate: '2024-06-01',
          text: 'Hello',
          rating: 8,
        },
      ],
      { defaultPropertyId: 'azzurro-central-sydney', forceDemo: true }
    );
    expect(result.reviews).toHaveLength(1);
    expect(result.reviews[0].propertyId).toBe('azzurro-central-sydney');
    expect(result.reviews[0].isDemo).toBe(true);
  });

  it('parses CSV headers case-insensitively', () => {
    const csv = [
      'id,property_id,date,text,rating',
      'c1,azzurro-central-sydney,2024-07-01,Nice hotel,8.5',
    ].join('\n');
    const result = parseCsv(csv);
    expect(result.errors).toHaveLength(0);
    expect(result.reviews[0].id).toBe('c1');
    expect(result.reviews[0].rating).toBe(8.5);
  });

  it('keeps pros and cons separate', () => {
    const result = parseJsonPayload([
      {
        id: 'r2',
        propertySlug: 'darling-harbour',
        date: '2024-08-01',
        pros: 'Friendly staff',
        cons: 'Slow wifi',
        text: 'Mixed stay',
      },
    ]);
    expect(result.reviews[0].positiveText).toBe('Friendly staff');
    expect(result.reviews[0].negativeText).toBe('Slow wifi');
  });

  it('parses page-card dumps for a selected hotel', () => {
    const dump = [
      {
        review_text:
          'Miguel\nAustralia\nMixed Pod Room\n4 nights · March 2026\nSolo traveller\nReviewed: 3 March 2026\nGood price\nScored 7.0\n7.0\nNice location\nLoud stairs\nHelpful\nNot helpful',
        score: null,
        date: null,
        positive: null,
        negative: null,
        html_class: 'x',
        test_id: 'review-card',
      },
      {
        review_text: 'Facilities, 6.5',
        test_id: 'review-subscore',
      },
    ];
    const result = parseJsonPayload(dump, {
      defaultPropertyId: 'azzurro-potts-point',
      forceDemo: true,
    });
    expect(result.format).toBe('page-cards');
    expect(result.reviews).toHaveLength(1);
    expect(result.reviews[0].propertyId).toBe('azzurro-potts-point');
    expect(result.reviews[0].rating).toBe(7);
    expect(result.reviews[0].reviewerName).toBe('Miguel');
    expect(result.reviews[0].isDemo).toBe(true);
    expect(result.reviews[0].positiveText).toMatch(/location/i);
    expect(result.reviews[0].negativeText).toMatch(/stairs/i);
  });

  it('requires hotel selection for page-card dumps', () => {
    const dump = [
      {
        review_text:
          'A\nAU\nRoom\n1 night · Jan 2026\nSolo\nReviewed: 1 January 2026\nOk\nScored 6.0\n6.0\nFine\nHelpful',
        test_id: 'review-card',
      },
    ];
    const result = parseJsonPayload(dump);
    expect(result.reviews).toHaveLength(0);
    expect(result.errors[0]?.message).toMatch(/hotel selection|propertyId/i);
  });

  it('guesses property from filename', () => {
    expect(
      guessPropertyIdFromFilename('Azzurro_Pod_Hotel_Potts_Point_-_Near_Kings_Cross.json')
    ).toBe('azzurro-potts-point');
    expect(guessPropertyIdFromFilename('darling-harbour-reviews.json')).toBe(
      'azzurro-darling-harbour'
    );
  });

  it('parses booking_output structured exports', () => {
    const result = parseJsonPayload(
      [
        {
          hotel_name: 'olympic_hotel_paddington',
          review_id: 'abc123',
          review_url: 'https://www.booking.com/reviews.html?r=abc123',
          score: 5,
          title: 'Good location',
          positive: 'Great location',
          negative: 'Aircon very loud.',
          language: 'en',
          reviewed_timestamp: 1795579678,
          reviewed_datetime_utc: '2026-11-25T04:07:58+00:00',
          reviewed_date: '2026-11-25',
          reviewer: 'Justine',
        },
      ],
      { forceDemo: true }
    );
    expect(result.format).toBe('structured');
    expect(result.errors).toHaveLength(0);
    expect(result.reviews).toHaveLength(1);
    expect(result.reviews[0].propertyId).toBe('azzurro-olympic-paddington');
    expect(result.reviews[0].rating).toBe(5);
    expect(result.reviews[0].reviewDate).toBe('2026-11-25');
    expect(result.reviews[0].positiveText).toBe('Great location');
    expect(result.reviews[0].negativeText).toBe('Aircon very loud.');
    expect(result.reviews[0].text).toContain('Good location');
    expect(result.reviews[0].sourceReviewId).toBe('abc123');
    expect(result.reviews[0].isDemo).toBe(true);
  });

  it('extracts Reviewed: date when date fields are null', () => {
    const dump = Array.from({ length: 5 }, (_, i) => ({
      review_text: `Guest${i}\nAustralia\nRoom\n1 night · March 2026\nSolo traveller\nReviewed: ${i + 1} March 2026\nTitle\nScored 7.0\n7.0\nGood stay\nHelpful`,
      score: null,
      date: null,
      positive: null,
      negative: null,
      test_id: 'review-card',
    }));
    // Pad with chrome so a naive structured parse would create thousands of date errors.
    for (let i = 0; i < 20; i++) {
      dump.push({
        review_text: `Facilities ${i}`,
        score: null,
        date: null,
        positive: null,
        negative: null,
        test_id: 'review-subscore',
      } as (typeof dump)[0]);
    }
    const result = parseJsonPayload(dump, {
      defaultPropertyId: 'azzurro-potts-point',
      forceDemo: true,
    });
    expect(result.format).toBe('page-cards');
    expect(result.reviews.length).toBe(5);
    expect(result.reviews.every((r) => r.reviewDate.startsWith('2026-03-'))).toBe(true);
    expect(result.errors.filter((e) => /missing review date/i.test(e.message))).toHaveLength(0);
  });
});

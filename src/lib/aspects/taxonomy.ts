import type { AspectId } from '@/lib/types/reviews';

export type AspectDefinition = {
  id: AspectId;
  label: string;
  keywords: string[];
  positiveHints: string[];
  negativeHints: string[];
};

/**
 * Configurable aspect taxonomy. One review may match multiple aspects.
 * Keywords are matched case-insensitively against review text.
 */
export const ASPECT_TAXONOMY: AspectDefinition[] = [
  {
    id: 'cleanliness',
    label: 'Cleanliness',
    keywords: ['clean', 'spotless', 'dirty', 'dust', 'stain', 'smell', 'hygiene', 'housekeeping', 'filthy', 'tidy'],
    positiveHints: ['spotless', 'immaculate', 'very clean', 'tidy'],
    negativeHints: ['dirty', 'dust', 'stain', 'smell', 'filthy', 'unclean'],
  },
  {
    id: 'staff',
    label: 'Staff / service',
    keywords: ['staff', 'service', 'receptionist', 'helpful', 'friendly', 'rude', 'attentive', 'manager', 'concierge', 'host'],
    positiveHints: ['helpful', 'friendly', 'attentive', 'welcoming'],
    negativeHints: ['rude', 'unhelpful', 'ignored', 'unprofessional'],
  },
  {
    id: 'location',
    label: 'Location',
    keywords: ['location', 'neighbourhood', 'neighborhood', 'area', 'close to', 'walk', 'transport', 'harbour', 'harbor', 'central', 'distance'],
    positiveHints: ['perfect location', 'great location', 'convenient', 'central'],
    negativeHints: ['far from', 'inconvenient', 'noisy area', 'unsafe'],
  },
  {
    id: 'room_comfort',
    label: 'Room condition',
    keywords: [
      'room',
      'bed',
      'mattress',
      'pillow',
      'comfortable',
      'comfort',
      'cozy',
      'cosy',
      'sleep',
      'air conditioning',
      'ac',
      'heating',
      'renovation',
      'maintenance',
      'mould',
      'mold',
    ],
    positiveHints: ['comfortable', 'cozy', 'cosy', 'slept well', 'well maintained'],
    negativeHints: ['uncomfortable', 'hard bed', 'cold', 'broken', 'mould', 'mold'],
  },
  {
    id: 'noise',
    label: 'Noise',
    keywords: [
      'noise',
      'noisy',
      'loud',
      'thin walls',
      'traffic noise',
      'street noise',
      'quiet',
      'soundproof',
      'sound proof',
    ],
    positiveHints: ['quiet', 'soundproof', 'peaceful', 'silent'],
    negativeHints: ['noisy', 'loud', 'thin walls', 'traffic noise', 'could hear'],
  },
  {
    id: 'facilities',
    label: 'Facilities',
    keywords: ['facilities', 'gym', 'pool', 'elevator', 'lift', 'parking', 'laundry', 'amenities', 'bathroom', 'shower'],
    positiveHints: ['great facilities', 'modern amenities', 'well equipped'],
    negativeHints: ['broken', 'out of order', 'outdated facilities'],
  },
  {
    id: 'food_breakfast',
    label: 'Food / breakfast',
    keywords: ['breakfast', 'food', 'restaurant', 'meal', 'coffee', 'buffet', 'dining', 'kitchen'],
    positiveHints: ['delicious', 'great breakfast', 'excellent food'],
    negativeHints: ['cold breakfast', 'limited food', 'poor breakfast', 'inedible'],
  },
  {
    id: 'value',
    label: 'Value for money',
    keywords: ['value', 'price', 'expensive', 'cheap', 'worth', 'overpriced', 'affordable', 'money'],
    positiveHints: ['good value', 'worth', 'affordable', 'reasonable price'],
    negativeHints: ['expensive', 'overpriced', 'not worth'],
  },
  {
    id: 'checkin',
    label: 'Check-in / check-out',
    keywords: ['check-in', 'check in', 'check-out', 'check out', 'reception', 'keys', 'late checkout', 'early check'],
    positiveHints: ['smooth check-in', 'quick check-in', 'easy check-out'],
    negativeHints: ['long wait', 'confusing check-in', 'delayed', 'problems checking'],
  },
  {
    id: 'wifi',
    label: 'Wi-Fi / connectivity',
    keywords: ['wifi', 'wi-fi', 'internet', 'connection', 'bandwidth', 'network'],
    positiveHints: ['fast wifi', 'reliable internet', 'strong connection'],
    negativeHints: ['slow wifi', 'no internet', 'dropped', 'unreliable wifi'],
  },
];

export const ASPECT_BY_ID = Object.fromEntries(
  ASPECT_TAXONOMY.map((a) => [a.id, a])
) as Record<AspectId, AspectDefinition>;

export const ANALYSIS_METHOD = 'sentiment-npm+keyword-aspects';
/** Bump when taxonomy / matching rules change so ops can tell analyses need refresh. */
export const ANALYSIS_VERSION = '1.1.0';

/** Chart colours bound to Vast console CSS tokens (read at call time for theme swaps). */
export function chartTheme() {
  if (typeof window === 'undefined') {
    return {
      grid: '#3e3e3e',
      axis: '#9f9f9f',
      brand: '#315fff',
      positive: '#12b76a',
      neutral: '#727272',
      negative: '#f04438',
      tooltip: {
        background: '#282828',
        border: '1px solid #595959',
        borderRadius: 4,
        color: '#f6f6f6',
      },
    };
  }

  const s = getComputedStyle(document.documentElement);
  const get = (name: string, fallback: string) => s.getPropertyValue(name).trim() || fallback;

  return {
    grid: get('--vc-divider', '#3e3e3e'),
    axis: get('--vc-text-2', '#9f9f9f'),
    brand: get('--vc-brand-500', '#315fff'),
    positive: get('--vc-success', '#12b76a'),
    neutral: get('--vc-text-3', '#727272'),
    negative: get('--vc-error', '#f04438'),
    tooltip: {
      background: get('--vc-bg-raised', '#282828'),
      border: `1px solid ${get('--vc-border', '#595959')}`,
      borderRadius: 4,
      color: get('--vc-text', '#f6f6f6'),
    },
  };
}

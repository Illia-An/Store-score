import { getMetricConfig } from './metric.config';
import { getMetricColor } from './metric-visualization.utils';

function parseHue(color: string): number {
  const match = /hsl\(([\d.]+)/.exec(color);
  return match ? Number(match[1]) : -1;
}

describe('metric-visualization.utils', () => {
  const fivePercent = getMetricConfig('five_percent');
  const tts = getMetricConfig('tts');

  describe('Test 5 — direction colors', () => {
    const min = 3;
    const max = 9;

    it('five_percent: higher values are greener', () => {
      const low = parseHue(getMetricColor(3, fivePercent, min, max));
      const high = parseHue(getMetricColor(9, fivePercent, min, max));
      expect(high).toBeGreaterThan(low);
    });

    it('tts: lower values are greener', () => {
      const low = parseHue(getMetricColor(3, tts, min, max));
      const high = parseHue(getMetricColor(9, tts, min, max));
      expect(low).toBeGreaterThan(high);
    });

    it('returns neutral color for null values', () => {
      expect(getMetricColor(null, fivePercent, min, max)).toBe('#f5f5f5');
    });
  });
});

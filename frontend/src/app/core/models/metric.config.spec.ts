import {
  chartPointTooltip,
  directionLabel,
  getMetricConfig,
  isTargetImprovingInDirection,
  METRIC_CONFIG,
} from './metric.config';

describe('metric.config', () => {
  const fivePercent = getMetricConfig('five_percent');
  const tts = getMetricConfig('tts');

  describe('Test 3 — target validation (TTS)', () => {
    it('accepts 6.2 → 4.5', () => {
      expect(isTargetImprovingInDirection(4.5, 6.2, tts)).toBeTrue();
    });

    it('rejects 6.2 → 8', () => {
      expect(isTargetImprovingInDirection(8, 6.2, tts)).toBeFalse();
    });
  });

  describe('metric registry', () => {
    it('exposes five_percent and tts', () => {
      expect(METRIC_CONFIG.map((metric) => metric.id)).toEqual(['five_percent', 'tts']);
    });

    it('tts metadata matches product copy', () => {
      expect(tts.label).toBe('Time To Serve');
      expect(tts.unit).toBe('min');
      expect(directionLabel(tts)).toBe('Lower is better');
    });
  });

  describe('chartPointTooltip', () => {
    it('formats period · series · metric value', () => {
      expect(chartPointTooltip('1/2024', 'Store', 78.5, fivePercent)).toBe(
        '1/2024 · Store · 78.5 %',
      );
    });

    it('accepts a pre-formatted value string', () => {
      expect(chartPointTooltip('Weight', 'This store', '0.43%')).toBe(
        'Weight · This store · 0.43%',
      );
    });
  });
});

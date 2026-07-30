import {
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
});

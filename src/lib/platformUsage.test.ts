import { formatUsage, usagePercent, usageStatus } from './platformUsage';

describe('platform usage helpers', () => {
  it('classifies capacity thresholds', () => {
    expect(usageStatus(49, 100)).toBe('healthy');
    expect(usageStatus(50, 100)).toBe('warning');
    expect(usageStatus(80, 100)).toBe('danger');
  });

  it('clamps percentage and formats bytes', () => {
    expect(usagePercent(120, 100)).toBe(100);
    expect(formatUsage(500 * 1024 * 1024, 'bytes')).toBe('500 MB');
  });
});

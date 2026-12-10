import { describe, it, expect } from 'vitest';
import { toLocalYMD } from '@/lib/utils';

describe('toLocalYMD', () => {
  it('returns YYYY-MM-DD strings unchanged without timezone shifting', () => {
    expect(toLocalYMD('2026-11-24')).toBe('2026-11-24');
    expect(toLocalYMD(' 2025-09-06 ')).toBe('2025-09-06');
  });

  it('returns empty string for null, undefined, or invalid dates', () => {
    expect(toLocalYMD(null)).toBe('');
    expect(toLocalYMD(undefined)).toBe('');
    expect(toLocalYMD('')).toBe('');
    expect(toLocalYMD('not-a-date')).toBe('');
  });

  it('formats a Date object using local calendar components rather than UTC', () => {
    const localMidnight = new Date(2026, 10, 24, 0, 0, 0); // Nov 24, 2026 local midnight
    expect(toLocalYMD(localMidnight)).toBe('2026-11-24');
  });
});

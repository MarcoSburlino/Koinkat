import { describe, it, expect } from 'vitest';
import { incrementalBookedFrom } from './sync-window';

const today = new Date(2026, 11, 28, 12);

describe('incrementalBookedFrom', () => {
  it('looks 14 days behind the last sync', () => {
    expect(incrementalBookedFrom('2026-12-28 08:09:17', '2026-09-20', today)).toBe('2026-12-14');
  });

  it('does not reach behind the start date the user chose', () => {
    expect(incrementalBookedFrom('2026-12-28 08:09:17', '2026-12-20', today)).toBe('2026-12-20');
  });

  it('still includes the day before the last sync when the start date is today', () => {
    expect(incrementalBookedFrom('2026-12-28 08:09:17', '2026-12-28', today)).toBe('2026-12-27');
  });

  it('caps the overlap at 89 days', () => {
    // Last sync 80 days ago: 14 more days would be 94, past the bank limit.
    expect(incrementalBookedFrom('2026-10-09 12:00:00', '2026-01-01', today)).toBe('2026-09-30');
  });

  it('leaves no gap after a pause longer than the cap', () => {
    expect(incrementalBookedFrom('2026-08-01 12:00:00', '2026-01-01', today)).toBe('2026-07-31');
  });
});

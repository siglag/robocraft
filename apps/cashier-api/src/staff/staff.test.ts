import { describe, expect, it } from 'vitest';
import { salaryStatus, thisPeriod } from './staff.service.js';

describe('salaries', () => {
  it('says whether a month is paid, partly paid, due or still to come', () => {
    expect(salaryStatus(400, 400, 1, '2026-12', '2026-12-20')).toEqual({ due: 0, status: 'paid' });
    expect(salaryStatus(400, 150, 1, '2026-12', '2026-12-20')).toEqual({
      due: 250,
      status: 'partly',
    });
    expect(salaryStatus(400, 0, 15, '2026-12', '2026-12-20')).toEqual({ due: 400, status: 'due' });
    expect(salaryStatus(400, 0, 28, '2026-12', '2026-12-20')).toEqual({
      due: 400,
      status: 'upcoming',
    });
  });

  it('names this month in the shop time zone', () => {
    expect(thisPeriod('Asia/Amman', new Date('2026-12-31T23:30:00Z'))).toBe('2027-01');
  });
});

import { defaultRecordingName } from './names';

describe('defaultRecordingName', () => {
  it('formats local date and time with zero padding', () => {
    expect(defaultRecordingName(new Date(2026, 10, 9, 14, 30, 5))).toBe('запис 2026-11-09 14-30-05');
    expect(defaultRecordingName(new Date(2026, 0, 2, 3, 4, 5))).toBe('запис 2026-01-02 03-04-05');
  });
});

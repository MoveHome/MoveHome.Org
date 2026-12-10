import { describe, expect, it } from 'vitest';
import { CHAPTERS, chapterIndexForTime } from '../components/HeroExplainerPlayer';

describe('HeroExplainerPlayer 4-beat chapters', () => {
  it('uses the exact Neon Studio 0.90x beat starts with ICANN narration', () => {
    expect(CHAPTERS.map((c) => c.seconds)).toEqual([0, 24.5, 53.5, 82.5]);
  });

  it('resolves the active beat across the full 104.109s timeline', () => {
    expect(chapterIndexForTime(0)).toBe(0);
    expect(chapterIndexForTime(24.499)).toBe(0);
    expect(chapterIndexForTime(24.5)).toBe(1);
    expect(chapterIndexForTime(53.5)).toBe(2);
    expect(chapterIndexForTime(82.5)).toBe(3);
    expect(chapterIndexForTime(104.109)).toBe(3);
  });
});

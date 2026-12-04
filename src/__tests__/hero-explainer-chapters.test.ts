import { describe, expect, it } from 'vitest';
import { CHAPTERS, chapterIndexForTime } from '../components/HeroExplainerPlayer';

describe('HeroExplainerPlayer 4-beat chapters', () => {
  it('uses the exact Neon Studio 0.90x beat starts', () => {
    expect(CHAPTERS.map((c) => c.seconds)).toEqual([0, 23.714, 52.548, 82.218]);
  });

  it('resolves the active beat across the full 104.109s timeline', () => {
    expect(chapterIndexForTime(0)).toBe(0);
    expect(chapterIndexForTime(23.713)).toBe(0);
    expect(chapterIndexForTime(23.714)).toBe(1);
    expect(chapterIndexForTime(52.548)).toBe(2);
    expect(chapterIndexForTime(82.218)).toBe(3);
    expect(chapterIndexForTime(104.109)).toBe(3);
  });
});

/**
 * @jest-environment node
 */
import {
  buildTimeline,
  chapterAt,
  chunkText,
  estimateSeconds,
  formatClock,
  MAX_UTTERANCE_CHARS,
  segmentContext,
  spokenText,
  utteranceAt,
  validateAudio,
  WORDS_PER_MINUTE,
  type AudioContent,
} from '@/features/studio/audio/script';
import { citableIndex } from '@/features/studio/validate/common';

import { AUDIO, SOURCES } from './fixtures';

const content = (): AudioContent => {
  const r = validateAudio(AUDIO, { index: citableIndex(SOURCES), style: 'discussion' });
  if (!r.ok) throw new Error(r.errors.join('; '));
  return r.value;
};

describe('spokenText', () => {
  it('removes Markdown, LaTeX and code that a voice would read as symbols', () => {
    expect(spokenText('The **key** idea is $x^2$, see `code` and # heading.')).toBe('The key idea is , see code and heading.');
    expect(spokenText('Before\n```js\nalert(1)\n```\nafter')).toBe('Before after');
    expect(spokenText('\\frac{a}{b} only')).toBe('a b only');
  });
});

describe('chunkText', () => {
  it('packs whole sentences into chunks under the limit', () => {
    const text = 'One. Two two. Three three three! Four?';
    expect(chunkText(text, 20)).toEqual(['One. Two two.', 'Three three three!', 'Four?']);
    expect(chunkText(text)).toEqual([text]);
  });

  it('breaks a very long sentence at word boundaries', () => {
    const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
    const chunks = chunkText(long);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.length <= MAX_UTTERANCE_CHARS)).toBe(true);
    expect(chunks.join(' ')).toBe(long);
  });

  it('returns nothing for blank text', () => {
    expect(chunkText('   ')).toEqual([]);
  });
});

describe('timeline', () => {
  it('estimates duration from word count and rate', () => {
    const words = Array.from({ length: WORDS_PER_MINUTE }, () => 'w').join(' ');
    expect(estimateSeconds(words)).toBeCloseTo(60);
    expect(estimateSeconds(words, 2)).toBeCloseTo(30);
  });

  it('lays utterances end to end, chapter by chapter', () => {
    const c = content();
    const t = buildTimeline(c);
    expect(t.chapters.map((ch) => ch.title)).toEqual(['Why sample', 'Aliasing']);
    expect(t.utterances[0]!.start).toBe(0);
    for (let i = 1; i < t.utterances.length; i++) expect(t.utterances[i]!.start).toBeGreaterThan(t.utterances[i - 1]!.start);
    expect(t.chapters[1]!.start).toBeCloseTo(t.chapters[0]!.duration);
    expect(t.total).toBeCloseTo(t.chapters[0]!.duration + t.chapters[1]!.duration);
    expect(t.utterances[t.chapters[1]!.firstUtterance]!.chapter).toBe(1);
    expect(t.segmentStart.get('0:1')).toBe(t.utterances.findIndex((u) => u.chapter === 0 && u.segment === 1));
    expect(t.utterances[1]!.speaker).toBe('b');
  });

  it('keeps utterance indices when the rate changes, only times scale', () => {
    const c = content();
    const slow = buildTimeline(c, 1);
    const fast = buildTimeline(c, 2);
    expect(fast.utterances.map((u) => u.text)).toEqual(slow.utterances.map((u) => u.text));
    expect(fast.total).toBeCloseTo(slow.total / 2);
  });

  it('finds the utterance at a time, clamped to the script', () => {
    const t = buildTimeline(content());
    expect(utteranceAt(t, -5)).toBe(0);
    expect(utteranceAt(t, t.total + 100)).toBe(t.utterances.length - 1);
    const second = t.utterances[1]!;
    expect(utteranceAt(t, second.start + second.duration / 2)).toBe(1);
    expect(chapterAt(t, t.utterances.length - 1)).toBe(1);
  });

  it('formats clock times', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(65.4)).toBe('1:05');
    expect(formatClock(3725)).toBe('1:02:05');
  });

  it('gives the transcript around a segment with the current line marked', () => {
    const text = segmentContext(content(), 0, 1);
    expect(text).toContain('Chapter 1: Why sample');
    expect(text).toContain('Teacher: Welcome. Today: **sampling**.');
    expect(text).toContain('>> Student: So what is the catch?');
    expect(segmentContext(content(), 9, 0)).toBe('');
  });
});

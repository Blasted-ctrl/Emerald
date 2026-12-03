import { AUDIO_STYLES, type AudioStyle } from '../settings';
import {
  arr,
  citations,
  CITATIONS_SCHEMA,
  cleanText,
  isObject,
  list,
  nullableStr,
  obj,
  oneOf,
  Problems,
  requiredText,
  str,
  strEnum,
  type CitableIndex,
  type Citation,
  type Validated,
} from '../validate/common';

/**
 * Audio lessons are scripts first: a chaptered, cited script is generated
 * and validated, then read aloud by the device's own text-to-speech. Each
 * segment carries the words to say (plain spoken English, maths read out)
 * and, optionally, what to show in the transcript (Markdown and LaTeX).
 */

export type SpeakerId = 'a' | 'b';

export type Segment = {
  speaker: SpeakerId;
  /** Spoken text: plain words, maths read aloud. */
  say: string;
  /** Transcript text (Markdown/LaTeX); falls back to `say`. */
  show: string;
  citations: Citation[];
  /** A question to pause on before continuing (optional checkpoint). */
  checkpoint: string | null;
};

export type Chapter = { title: string; summary: string; segments: Segment[] };

export type AudioContent = {
  title: string;
  style: AudioStyle;
  speakers: { id: SpeakerId; name: string }[];
  chapters: Chapter[];
};

export const AUDIO_LIMITS = { chapters: 12, segmentsPerChapter: 24, say: 1500, show: 2000 } as const;

export const AUDIO_SCHEMA = obj({
  title: str,
  chapters: arr(
    obj({
      title: str,
      summary: str,
      segments: arr(obj({ speaker: strEnum(['a', 'b']), say: str, show: str, citations: CITATIONS_SCHEMA, checkpoint: nullableStr })),
    }),
  ),
});

/**
 * Speakers get fixed generic names: the script never claims to be a real
 * person, and the device voices are never made to imitate one.
 */
export function speakersFor(style: AudioStyle): AudioContent['speakers'] {
  return style === 'discussion'
    ? [
        { id: 'a', name: 'Teacher' },
        { id: 'b', name: 'Student' },
      ]
    : [{ id: 'a', name: 'Teacher' }];
}

/** Removes Markdown and LaTeX syntax that a speech engine would read out as symbols. */
export function spokenText(v: unknown): string {
  return cleanText(v, AUDIO_LIMITS.say)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\$\$?[^$]*\$\$?/g, ' ')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[`*_#>|~^{}\\$[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function validateAudio(input: unknown, ctx: { index: CitableIndex; style: AudioStyle }): Validated<AudioContent> {
  const p = new Problems();
  if (!isObject(input)) return { ok: false, errors: ['The script is not an object'] };
  const style = oneOf(AUDIO_STYLES, ctx.style, 'lecture');
  const speakers = speakersFor(style);
  const twoVoices = speakers.length === 2;
  let blanked = 0;
  const chapters = list(input.chapters, AUDIO_LIMITS.chapters)
    .filter(isObject)
    .map((c) => ({
      title: cleanText(c.title, 100),
      summary: cleanText(c.summary, 400),
      segments: list(c.segments, AUDIO_LIMITS.segmentsPerChapter)
        .filter(isObject)
        .map((s) => {
          const say = spokenText(s.say);
          if (!say && cleanText(s.say, 10)) blanked++;
          return {
            speaker: (twoVoices && s.speaker === 'b' ? 'b' : 'a') as SpeakerId,
            say,
            show: cleanText(s.show, AUDIO_LIMITS.show),
            citations: citations(p, s.citations, ctx.index),
            checkpoint: cleanText(s.checkpoint, 300) || null,
          };
        })
        .filter((s) => s.say),
    }))
    .filter((c) => c.title && c.segments.length);
  if (blanked) p.warn('Some lines were only symbols and could not be spoken, so they were left out.');
  if (!chapters.length) p.error('The script has no chapters');
  return p.result({ title: requiredText(p, input.title, 120, 'A title'), style, speakers, chapters });
}

// ---- Timeline -----------------------------------------------------------------------------

/** Average speaking speed at rate 1, in words per minute. */
export const WORDS_PER_MINUTE = 160;
/** Short pause between segments, in seconds at rate 1. */
export const SEGMENT_GAP_S = 0.4;
/** Upper bound for one call to the speech engine (well under Android's limit). */
export const MAX_UTTERANCE_CHARS = 360;

/** One call to the speech engine: a few sentences of one segment. */
export type Utterance = {
  index: number;
  chapter: number;
  segment: number;
  speaker: SpeakerId;
  text: string;
  /** Estimated start and length in seconds at the given rate. */
  start: number;
  duration: number;
};

export type Timeline = {
  utterances: Utterance[];
  chapters: { index: number; title: string; start: number; duration: number; firstUtterance: number }[];
  /** First utterance of each segment, keyed "chapter:segment". */
  segmentStart: Map<string, number>;
  total: number;
};

/** Splits text into sentences, then packs them into chunks of at most `max` characters. */
export function chunkText(text: string, max = MAX_UTTERANCE_CHARS): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?]+(?:[.!?]+["')\]]*|$)\s*/g)?.map((s) => s.trim()).filter(Boolean) ?? [clean];
  const pieces: string[] = [];
  for (const s of sentences) {
    if (s.length <= max) {
      pieces.push(s);
      continue;
    }
    // A very long sentence: break at word boundaries.
    let line = '';
    for (const word of s.split(' ')) {
      const w = word.length > max ? word.slice(0, max) : word;
      if (line && line.length + 1 + w.length > max) {
        pieces.push(line);
        line = w;
      } else line = line ? `${line} ${w}` : w;
    }
    if (line) pieces.push(line);
  }
  const chunks: string[] = [];
  for (const piece of pieces) {
    const last = chunks[chunks.length - 1];
    if (last !== undefined && last.length + 1 + piece.length <= max) chunks[chunks.length - 1] = `${last} ${piece}`;
    else chunks.push(piece);
  }
  return chunks;
}

export function estimateSeconds(text: string, rate = 1): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return (words / WORDS_PER_MINUTE) * 60 / Math.max(0.25, rate);
}

export function buildTimeline(content: Pick<AudioContent, 'chapters'>, rate = 1): Timeline {
  const utterances: Utterance[] = [];
  const chapters: Timeline['chapters'] = [];
  const segmentStart = new Map<string, number>();
  const gap = SEGMENT_GAP_S / Math.max(0.25, rate);
  let t = 0;
  content.chapters.forEach((chapter, ci) => {
    const chapterStart = t;
    const first = utterances.length;
    chapter.segments.forEach((segment, si) => {
      segmentStart.set(`${ci}:${si}`, utterances.length);
      for (const text of chunkText(segment.say)) {
        const duration = estimateSeconds(text, rate);
        utterances.push({ index: utterances.length, chapter: ci, segment: si, speaker: segment.speaker, text, start: t, duration });
        t += duration;
      }
      t += gap;
    });
    chapters.push({ index: ci, title: chapter.title, start: chapterStart, duration: t - chapterStart, firstUtterance: first });
  });
  return { utterances, chapters, segmentStart, total: t };
}

/** The utterance playing at `seconds` (clamped to the script). */
export function utteranceAt(timeline: Timeline, seconds: number): number {
  const list = timeline.utterances;
  if (!list.length) return 0;
  if (seconds <= 0) return 0;
  let lo = 0;
  let hi = list.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (list[mid]!.start <= seconds) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The chapter an utterance belongs to. */
export function chapterAt(timeline: Timeline, utterance: number): number {
  return timeline.utterances[utterance]?.chapter ?? 0;
}

/** "4:05" or "1:02:09". */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

/**
 * The transcript around a segment, for a question asked while paused: the
 * current segment and up to `around` segments either side in the same
 * chapter, each labelled with its speaker.
 */
export function segmentContext(content: AudioContent, chapter: number, segment: number, around = 2): string {
  const c = content.chapters[chapter];
  if (!c) return '';
  const name = (id: SpeakerId) => content.speakers.find((s) => s.id === id)?.name ?? 'Speaker';
  const lines: string[] = [`Chapter ${chapter + 1}: ${c.title}`];
  for (let i = Math.max(0, segment - around); i <= Math.min(c.segments.length - 1, segment + around); i++) {
    const s = c.segments[i]!;
    lines.push(`${i === segment ? '>> ' : ''}${name(s.speaker)}: ${s.show || s.say}`);
  }
  return lines.join('\n');
}

import type { SessionKind } from '@/types/models';

/**
 * What a syllabus import produces, before anything is created. Every source
 * (the AI server, the offline reader, typing by hand) ends up here and goes
 * through `parseExtraction`, which trims, bounds, drops what cannot be used
 * and explains what it dropped.
 */

export const SYLLABUS_ASSESSMENT_KINDS = ['exam', 'quiz', 'assignment', 'project', 'lab', 'other'] as const;
export type SyllabusAssessmentKind = (typeof SYLLABUS_ASSESSMENT_KINDS)[number];

export const ASSESSMENT_KIND_LABELS: Record<SyllabusAssessmentKind, string> = {
  exam: 'Exam',
  quiz: 'Quiz',
  assignment: 'Assignment',
  project: 'Project',
  lab: 'Lab',
  other: 'Other',
};

/** Exams and quizzes become exam dates; everything else an assignment. */
export function isExamKind(kind: SyllabusAssessmentKind): boolean {
  return kind === 'exam' || kind === 'quiz';
}

export type ExtractedAssessment = {
  title: string;
  kind: SyllabusAssessmentKind;
  /** Local calendar date, YYYY-MM-DD. */
  date: string | null;
  /** Local time, HH:MM (24 h). */
  time: string | null;
  weightPercent: number | null;
  notes: string;
};

export type ExtractedTopic = { name: string; week: number | null; chapters: string };

export type ExtractedMeeting = { weekday: number; start: string; end: string; location: string; kind: SessionKind };

export type SyllabusExtraction = {
  course: { name: string; code: string; professor: string; officeHours: string };
  books: string[];
  objectives: string[];
  topics: ExtractedTopic[];
  assessments: ExtractedAssessment[];
  meetings: ExtractedMeeting[];
  /** Rules for exams and coursework (permitted materials, late policy...). */
  policies: string[];
};

export const EMPTY_EXTRACTION: SyllabusExtraction = {
  course: { name: '', code: '', professor: '', officeHours: '' },
  books: [],
  objectives: [],
  topics: [],
  assessments: [],
  meetings: [],
  policies: [],
};

export const LIMITS = { topics: 60, assessments: 40, meetings: 14, objectives: 40, books: 12, policies: 20 } as const;

const SESSION_KINDS: readonly SessionKind[] = ['lecture', 'lab', 'tutorial', 'seminar'];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const str = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n).trimEnd() : s);

/** "2026-03-09" when it is a real calendar date, else null. */
export function cleanDate(v: unknown): string | null {
  const s = str(v);
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d || y < 2000 || y > 2100) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** "9:05", "09:05", "9:05 pm", "21:05" → "09:05" / "21:05"; else null. */
export function cleanTime(v: unknown): string | null {
  const s = str(v).toLowerCase();
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/.exec(s);
  if (!m || (!m[2] && !m[3])) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  const ampm = m[3]?.replace(/\./g, '');
  if (ampm) {
    if (h < 1 || h > 12) return null;
    if (ampm === 'pm' && h !== 12) h += 12;
    if (ampm === 'am' && h === 12) h = 0;
  }
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export function timeToMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h! * 60 + m!;
}

function weekdayOf(v: unknown): number | null {
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 6) return v;
  const s = str(v).toLowerCase();
  if (!s) return null;
  const i = WEEKDAYS.findIndex((d) => d.startsWith(s.slice(0, 3)));
  return i >= 0 && s.length >= 2 ? i : null;
}

function kindOf(v: unknown): SyllabusAssessmentKind {
  const s = str(v).toLowerCase();
  return (SYLLABUS_ASSESSMENT_KINDS as readonly string[]).includes(s) ? (s as SyllabusAssessmentKind) : 'other';
}

function uniqueStrings(list: unknown, max: number, maxLen: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of Array.isArray(list) ? list : []) {
    const s = cut(str(v), maxLen);
    const k = s.toLowerCase();
    if (!s || seen.has(k)) continue;
    seen.add(k);
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Validates and repairs an extraction from any source. Never throws: what
 * cannot be used is dropped and listed in `warnings`.
 */
export function parseExtraction(raw: unknown): { extraction: SyllabusExtraction; warnings: string[] } {
  const warnings: string[] = [];
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const c = o.course && typeof o.course === 'object' ? (o.course as Record<string, unknown>) : {};
  const course = {
    name: cut(str(c.name), 120),
    code: cut(str(c.code), 30),
    professor: cut(str(c.professor), 120),
    officeHours: cut(str(c.officeHours), 300),
  };

  const topics: ExtractedTopic[] = [];
  const seenTopics = new Set<string>();
  for (const t of Array.isArray(o.topics) ? o.topics : []) {
    const r: Record<string, unknown> = t && typeof t === 'object' ? (t as Record<string, unknown>) : { name: t };
    const name = cut(str(r.name), 120);
    if (!name) continue;
    if (seenTopics.has(name.toLowerCase())) continue;
    seenTopics.add(name.toLowerCase());
    const week = typeof r.week === 'number' && Number.isInteger(r.week) && r.week >= 0 && r.week <= 60 ? r.week : null;
    topics.push({ name, week, chapters: cut(str(r.chapters), 120) });
  }
  if (topics.length > LIMITS.topics) {
    warnings.push(`Only the first ${LIMITS.topics} topics were kept`);
    topics.length = LIMITS.topics;
  }

  const assessments: ExtractedAssessment[] = [];
  for (const a of Array.isArray(o.assessments) ? o.assessments : []) {
    if (!a || typeof a !== 'object') continue;
    const r = a as Record<string, unknown>;
    const title = cut(str(r.title), 160);
    if (!title) {
      warnings.push('An assessment without a title was left out');
      continue;
    }
    const date = cleanDate(r.date);
    if (str(r.date) && !date) warnings.push(`${title}: the date "${str(r.date)}" was not understood`);
    const w = typeof r.weightPercent === 'number' && Number.isFinite(r.weightPercent) ? r.weightPercent : null;
    if (w != null && (w < 0 || w > 100)) warnings.push(`${title}: a weight of ${w}% was ignored`);
    const item: ExtractedAssessment = {
      title,
      kind: kindOf(r.kind),
      date,
      time: date ? cleanTime(r.time) : null,
      weightPercent: w != null && w >= 0 && w <= 100 ? Math.round(w * 100) / 100 : null,
      notes: cut(str(r.notes), 500),
    };
    if (assessments.some((x) => x.title.toLowerCase() === title.toLowerCase() && x.date === item.date)) continue;
    assessments.push(item);
  }
  if (assessments.length > LIMITS.assessments) {
    warnings.push(`Only the first ${LIMITS.assessments} assessments were kept`);
    assessments.length = LIMITS.assessments;
  }
  const weights = assessments.reduce((n, a) => n + (a.weightPercent ?? 0), 0);
  if (weights > 100.5) warnings.push(`The weights add up to ${Math.round(weights)}%, more than 100%. Check them against the syllabus.`);

  const meetings: ExtractedMeeting[] = [];
  for (const m of Array.isArray(o.meetings) ? o.meetings : []) {
    if (!m || typeof m !== 'object') continue;
    const r = m as Record<string, unknown>;
    const weekday = weekdayOf(r.weekday);
    const start = cleanTime(r.start);
    const end = cleanTime(r.end);
    if (weekday == null || !start || !end || timeToMinutes(end) <= timeToMinutes(start)) {
      warnings.push('A class time with an unclear day or time was left out');
      continue;
    }
    if (meetings.some((x) => x.weekday === weekday && x.start === start)) continue;
    const kind = SESSION_KINDS.includes(str(r.kind).toLowerCase() as SessionKind) ? (str(r.kind).toLowerCase() as SessionKind) : 'lecture';
    meetings.push({ weekday, start, end, location: cut(str(r.location), 120), kind });
    if (meetings.length >= LIMITS.meetings) break;
  }

  return {
    extraction: {
      course,
      books: uniqueStrings(o.books, LIMITS.books, 300),
      objectives: uniqueStrings(o.objectives, LIMITS.objectives, 300),
      topics,
      assessments,
      meetings,
      policies: uniqueStrings(o.policies, LIMITS.policies, 300),
    },
    warnings,
  };
}

/** Local epoch ms for a date and optional time. Exams default to 09:00, deadlines to 23:59. */
export function toTimestamp(date: string | null, time: string | null, kind: SyllabusAssessmentKind): number | null {
  if (!date) return null;
  const [y, m, d] = date.split('-').map(Number);
  const minutes = time ? timeToMinutes(time) : isExamKind(kind) ? 9 * 60 : 23 * 60 + 59;
  return new Date(y!, m! - 1, d!, Math.floor(minutes / 60), minutes % 60).getTime();
}

/** JSON schema for the AI server's structured output. */
export const EXTRACTION_SCHEMA = {
  name: 'syllabus',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['course', 'books', 'objectives', 'topics', 'assessments', 'meetings', 'policies'],
    properties: {
      course: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'code', 'professor', 'officeHours'],
        properties: { name: { type: 'string' }, code: { type: 'string' }, professor: { type: 'string' }, officeHours: { type: 'string' } },
      },
      books: { type: 'array', items: { type: 'string' } },
      objectives: { type: 'array', items: { type: 'string' } },
      topics: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'week', 'chapters'],
          properties: { name: { type: 'string' }, week: { type: ['integer', 'null'] }, chapters: { type: 'string' } },
        },
      },
      assessments: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'kind', 'date', 'time', 'weightPercent', 'notes'],
          properties: {
            title: { type: 'string' },
            kind: { type: 'string', enum: [...SYLLABUS_ASSESSMENT_KINDS] },
            date: { type: ['string', 'null'] },
            time: { type: ['string', 'null'] },
            weightPercent: { type: ['number', 'null'] },
            notes: { type: 'string' },
          },
        },
      },
      meetings: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['weekday', 'start', 'end', 'location', 'kind'],
          properties: {
            weekday: { type: 'string', enum: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] },
            start: { type: 'string' },
            end: { type: 'string' },
            location: { type: 'string' },
            kind: { type: 'string', enum: [...SESSION_KINDS] },
          },
        },
      },
      policies: { type: 'array', items: { type: 'string' } },
    },
  },
};

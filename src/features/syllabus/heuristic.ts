import { cleanTime, parseExtraction, type ExtractedAssessment, type SyllabusAssessmentKind, type SyllabusExtraction } from './schema';

/**
 * Reads a syllabus without the AI server. It only finds what is written in
 * recognisable patterns (a course code, "Professor: ...", "Week 3: ...",
 * lines naming an exam or assignment with a date or a weight, a bulleted
 * objectives list, class days with a time range). Everything it finds is
 * shown for review like an AI extraction; anything it misses can be added
 * by hand on the review screen.
 */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_RE = '(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const DAY_RE = '(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*';

const ASSESSMENT_WORDS: [RegExp, SyllabusAssessmentKind][] = [
  [/\b(mid-?terms?|final exam|final examination|exams?|examinations?|tests?)\b/i, 'exam'],
  [/\bquiz(zes)?\b/i, 'quiz'],
  [/\bprojects?\b/i, 'project'],
  [/\b(labs?|laboratory|laboratories)( reports?)?\b/i, 'lab'],
  [/\b(assignments?|homeworks?|problem sets?|essays?|reports?|presentations?)\b/i, 'assignment'],
];

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Picks the year for a day and month written without one: the year that puts
 * the date closest to a window from 60 days before `now` to 305 days after.
 */
export function inferYear(month: number, day: number, now: number): number {
  const year = new Date(now).getFullYear();
  for (const y of [year, year + 1, year - 1]) {
    const t = new Date(y, month - 1, day).getTime();
    if (t >= now - 60 * 86_400_000 && t <= now + 305 * 86_400_000) return y;
  }
  return year;
}

/** Finds the first date in a line: ISO, "Oct 12[, 2026]" or "12 Oct[ 2026]". */
export function findDate(line: string, now: number): string | null {
  const iso = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(line);
  if (iso) return `${iso[1]}-${pad(Number(iso[2]))}-${pad(Number(iso[3]))}`;
  const md = new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, 'i').exec(line);
  const dm = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_RE}(?:,?\\s+(\\d{4}))?`, 'i').exec(line);
  let month: number | null = null;
  let day: number | null = null;
  let year: number | null = null;
  if (md && (!dm || md.index <= dm.index)) {
    month = MONTHS.indexOf(md[1]!.slice(0, 3).toLowerCase()) + 1;
    day = Number(md[2]);
    year = md[3] ? Number(md[3]) : null;
  } else if (dm) {
    day = Number(dm[1]);
    month = MONTHS.indexOf(dm[2]!.slice(0, 3).toLowerCase()) + 1;
    year = dm[3] ? Number(dm[3]) : null;
  }
  if (!month || !day || day > 31) return null;
  const y = year ?? inferYear(month, day, now);
  return `${y}-${pad(month)}-${pad(day)}`;
}

function findTime(line: string): string | null {
  const m = /\b(\d{1,2}:\d{2}\s*(?:am|pm)?|\d{1,2}\s*(?:am|pm))\b/i.exec(line);
  return m ? cleanTime(m[1]!.replace(/\s+/g, ' ')) : null;
}

function assessmentFrom(line: string, now: number): ExtractedAssessment | null {
  const match = ASSESSMENT_WORDS.find(([re]) => re.test(line));
  if (!match) return null;
  const weight = /(\d{1,3}(?:\.\d+)?)\s*%/.exec(line);
  const date = findDate(line, now);
  if (!weight && !date) return null;
  // The title is the text before the first date, weight or separator run.
  const cutAt = Math.min(
    ...[weight?.index, line.search(new RegExp(`\\b${MONTH_RE}\\s+\\d`, 'i')), line.search(/\b\d{1,2}(?:st|nd|rd|th)?\s+[a-z]{3}/i), line.search(/\b\d{4}-\d/), line.search(/\s[-–—|(]\s?/), line.search(/[:(]\s/)]
      .filter((i): i is number => i != null && i > 0),
    line.length,
  );
  const title = line
    .slice(0, cutAt)
    .replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '')
    .replace(/[\s,:;–—-]+$/, '')
    .trim();
  return {
    title: (title || line.trim()).slice(0, 80),
    kind: match[1],
    date,
    time: date ? findTime(line) : null,
    weightPercent: weight ? Number(weight[1]) : null,
    notes: '',
  };
}

function meetingsFrom(line: string): { weekday: string; start: string; end: string; location: string }[] {
  const re = new RegExp(
    `^((?:${DAY_RE}\\s*(?:,|&|and|/)?\\s*)+)\\s*(\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)?)\\s*(?:-|–|to)\\s*(\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)?)(.*)$`,
    'i',
  );
  const m = re.exec(line.replace(/^(?:lectures?|class(?:es)?|meets?|schedule|time)\s*[:\-–]?\s*/i, '').trim());
  if (!m) return [];
  const days = m[1]!.match(new RegExp(DAY_RE, 'gi')) ?? [];
  let start = m[m.length - 3]!.trim();
  const end = m[m.length - 2]!.trim();
  // "2-3:30pm": the start borrows the end's am/pm.
  const suffix = /(am|pm)$/i.exec(end);
  if (suffix && !/(am|pm)$/i.test(start)) start = `${start}${start.includes(':') ? '' : ':00'} ${suffix[1]}`;
  const location = m[m.length - 1]!.replace(/^[\s,;:–-]+/, '').replace(/^in\s+/i, '').trim();
  return days.map((d) => ({ weekday: d, start: /:|am|pm/i.test(start) ? start : `${start}:00`, end: /:|am|pm/i.test(end) ? end : `${end}:00`, location: location.slice(0, 120) }));
}

export function heuristicExtract(text: string, now: number): { extraction: SyllabusExtraction; warnings: string[] } {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim());
  const course = { name: '', code: '', professor: '', officeHours: '' };
  const books: string[] = [];
  const objectives: string[] = [];
  const topics: { name: string; week: number | null; chapters: string }[] = [];
  const assessments: ExtractedAssessment[] = [];
  const meetings: ReturnType<typeof meetingsFrom> = [];
  const policies: string[] = [];

  let inObjectives = false;
  for (const [i, line] of lines.entries()) {
    if (!line) {
      if (objectives.length) inObjectives = false;
      continue;
    }
    if (!course.code && i < 15) {
      const code = /\b([A-Z]{2,5})\s?-?(\d{3,4}[A-Z]?)\b/.exec(line);
      if (code) {
        course.code = `${code[1]} ${code[2]}`;
        const rest = line.replace(code[0], '').replace(/^[\s:–—-]+|[\s:–—-]+$/g, '');
        if (rest && !course.name) course.name = rest.slice(0, 120);
        continue;
      }
    }
    const prof = /^(?:professor|instructor|lecturer|prof\.|taught by)\s*[:\-–]?\s*(.+)$/i.exec(line);
    if (prof && !course.professor) {
      course.professor = prof[1]!.split(/[,;(]|\s{2,}|email|e-mail/i)[0]!.trim().slice(0, 120);
      continue;
    }
    const office = /^office hours?\s*[:\-–]\s*(.+)$/i.exec(line);
    if (office) {
      course.officeHours = office[1]!.slice(0, 300);
      continue;
    }
    const book = /^(?:required\s+)?(?:textbooks?|texts?|books?|reading)\s*[:\-–]\s*(.+)$/i.exec(line);
    if (book) {
      books.push(book[1]!);
      continue;
    }
    if (/^(?:course |learning )?(?:objectives|outcomes|goals)\b/i.test(line)) {
      inObjectives = true;
      continue;
    }
    const bullet = /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/.exec(line);
    if (inObjectives) {
      if (bullet) {
        objectives.push(bullet[1]!);
        continue;
      }
      inObjectives = false;
    }
    const topic = /^(week|lecture|chapter|unit|module|session|topic)\s*(\d{1,2})\s*[:.)\-–]\s*(.+)$/i.exec(line);
    if (topic) {
      const name = topic[3]!.replace(/\s*[(\[].*?[)\]]\s*$/, '').trim();
      const assessment = assessmentFrom(topic[3]!, now);
      if (assessment && findDate(topic[3]!, now)) assessments.push(assessment);
      else if (name) topics.push({ name, week: /week/i.test(topic[1]!) ? Number(topic[2]) : null, chapters: '' });
      continue;
    }
    const meeting = meetingsFrom(line);
    if (meeting.length) {
      meetings.push(...meeting);
      continue;
    }
    const assessment = assessmentFrom(line, now);
    if (assessment) {
      assessments.push(assessment);
      continue;
    }
    if (/\b(calculator|formula sheet|cheat sheet|closed[- ]book|open[- ]book|permitted|not allowed|late (?:work|submissions?|penalty))\b/i.test(line)) {
      policies.push(line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, ''));
    }
  }
  if (!course.name) course.name = lines.find((l) => l.length > 3 && l.length < 100) ?? '';
  return parseExtraction({ course, books, objectives, topics, assessments, meetings, policies });
}

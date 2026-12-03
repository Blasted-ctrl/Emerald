/**
 * Domain models. Timestamps are epoch milliseconds (local wall-clock instants).
 * IDs are opaque strings so records can later sync without collisions.
 */

export type ID = string;

export type Semester = {
  id: ID;
  name: string;
  startDate: number | null;
  endDate: number | null;
  createdAt: number;
  updatedAt: number;
};

export type Course = {
  id: ID;
  semesterId: ID | null;
  name: string;
  code: string;
  professor: string;
  color: string;
  icon: CourseIcon;
  archivedAt: number | null;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
};

export const COURSE_ICONS = [
  'book-open',
  'sigma',
  'function',
  'cpu',
  'circuit-board',
  'binary',
  'code',
  'terminal',
  'chart-line',
  'calculator',
  'atom',
  'flask',
  'zap',
  'network',
  'database',
  'globe',
  'languages',
  'landmark',
  'microscope',
  'graduation-cap',
] as const;
export type CourseIcon = (typeof COURSE_ICONS)[number];

export type SessionKind = 'lecture' | 'lab' | 'tutorial' | 'seminar';

/** A recurring weekly class meeting. */
export type CourseMeeting = {
  id: ID;
  courseId: ID;
  /** 0 = Sunday ... 6 = Saturday (JS Date#getDay). */
  weekday: number;
  /** Minutes after local midnight. */
  startMinute: number;
  endMinute: number;
  location: string;
  kind: SessionKind;
};

export type Topic = {
  id: ID;
  courseId: ID;
  name: string;
  sortOrder: number;
  createdAt: number;
};

export type AssignmentStatus = 'todo' | 'in_progress' | 'done';
export type Priority = 0 | 1 | 2;

export type Assignment = {
  id: ID;
  courseId: ID;
  topicId: ID | null;
  title: string;
  notes: string;
  dueAt: number | null;
  status: AssignmentStatus;
  priority: Priority;
  completedAt: number | null;
  createdAt: number;
  updatedAt: number;
};

/** A real, scheduled examination for a course (not a practice exam). */
export type Exam = {
  id: ID;
  courseId: ID;
  title: string;
  startsAt: number;
  durationMinutes: number | null;
  location: string;
  weightPercent: number | null;
  notes: string;
  createdAt: number;
  updatedAt: number;
};

export type StudySessionKind = 'pomodoro' | 'stopwatch' | 'manual';

export type StudySession = {
  id: ID;
  courseId: ID | null;
  kind: StudySessionKind;
  startedAt: number;
  endedAt: number;
  durationSeconds: number;
  goal: string;
  completed: boolean;
  notes: string;
};

export type Notebook = {
  id: ID;
  courseId: ID | null;
  title: string;
  paperTemplate: PaperTemplate;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number | null;
};

export type PaperTemplate =
  | 'blank'
  | 'lined'
  | 'grid'
  | 'dotted'
  | 'engineering'
  | 'cornell'
  | 'isometric';

export type DocumentRecord = {
  id: ID;
  courseId: ID | null;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  pageCount: number | null;
  createdAt: number;
  lastOpenedAt: number | null;
};

export type ThemePreference = 'system' | 'light' | 'dark';
export type AccentId = 'emerald' | 'teal' | 'sky' | 'amber' | 'rose';
export type PaperTone = 'white' | 'ivory' | 'mint' | 'grey';
/** Which screen the app opens on. */
export type StartScreen = 'home' | 'notes';

export type FocusDefaults = {
  workMinutes: number;
  breakMinutes: number;
  longBreakMinutes: number;
  cyclesBeforeLongBreak: number;
};

export type AppSettings = {
  displayName: string;
  themePreference: ThemePreference;
  dailyGoalMinutes: number;
  weeklyGoalMinutes: number;
  /** 0 = Sunday, 1 = Monday. */
  weekStartsOn: 0 | 1;
  sidebarCollapsed: boolean;
  focus: FocusDefaults;
  currentSemesterId: ID | null;
  accent: AccentId;
  /** Paper colour for notebook pages, independent of the app theme. */
  paperTone: PaperTone;
  startScreen: StartScreen;
};

export const DEFAULT_SETTINGS: AppSettings = {
  displayName: '',
  themePreference: 'system',
  dailyGoalMinutes: 120,
  weeklyGoalMinutes: 600,
  weekStartsOn: 1,
  sidebarCollapsed: false,
  focus: {
    workMinutes: 50,
    breakMinutes: 10,
    longBreakMinutes: 20,
    cyclesBeforeLongBreak: 3,
  },
  currentSemesterId: null,
  accent: 'emerald',
  paperTone: 'white',
  startScreen: 'home',
};

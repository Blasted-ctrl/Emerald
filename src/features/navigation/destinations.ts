import {
  BookOpen,
  CalendarDays,
  ChartColumn,
  ClipboardCheck,
  FileText,
  Layers,
  LayoutDashboard,
  NotebookPen,
  Settings,
  Sparkles,
  Timer,
  type LucideIcon,
} from 'lucide-react-native';

export type Destination = {
  /** Route name inside the (tabs) group. */
  route: string;
  href: '/' | `/${string}`;
  label: string;
  icon: LucideIcon;
  group: 'study' | 'material' | 'insight' | 'system';
};

export const DESTINATIONS: readonly Destination[] = [
  { route: 'index', href: '/', label: 'Overview', icon: LayoutDashboard, group: 'study' },
  { route: 'courses', href: '/courses', label: 'Courses', icon: BookOpen, group: 'study' },
  { route: 'calendar', href: '/calendar', label: 'Calendar', icon: CalendarDays, group: 'study' },
  { route: 'focus', href: '/focus', label: 'Focus', icon: Timer, group: 'study' },
  { route: 'notebooks', href: '/notebooks', label: 'Notebooks', icon: NotebookPen, group: 'material' },
  { route: 'documents', href: '/documents', label: 'Documents', icon: FileText, group: 'material' },
  { route: 'tutor', href: '/tutor', label: 'AI Tutor', icon: Sparkles, group: 'material' },
  { route: 'exams', href: '/exams', label: 'Practice exams', icon: ClipboardCheck, group: 'material' },
  { route: 'flashcards', href: '/flashcards', label: 'Flashcards', icon: Layers, group: 'material' },
  { route: 'analytics', href: '/analytics', label: 'Analytics', icon: ChartColumn, group: 'insight' },
  { route: 'settings', href: '/settings', label: 'Settings', icon: Settings, group: 'system' },
];

export const GROUP_LABELS: Record<Destination['group'], string | null> = {
  study: null,
  material: 'Material',
  insight: 'Insight',
  system: null,
};

/** Shown in the phone bottom bar; the rest live under "More". */
export const PHONE_PRIMARY_ROUTES = ['index', 'courses', 'calendar', 'focus'];

export function destinationByRoute(route: string): Destination | undefined {
  return DESTINATIONS.find((d) => d.route === route);
}

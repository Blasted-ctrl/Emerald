import {
  BookMarked,
  BookOpen,
  CalendarDays,
  ChartColumn,
  ClipboardCheck,
  FlaskConical,
  Gem,
  Layers,
  LayoutDashboard,
  NotebookPen,
  Network,
  Settings,
  Sigma,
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
  group: 'main' | 'study' | 'explore' | 'insight' | 'system';
};

export const DESTINATIONS: readonly Destination[] = [
  { route: 'index', href: '/', label: 'Home', icon: LayoutDashboard, group: 'main' },
  { route: 'notebooks', href: '/notebooks', label: 'Notes', icon: NotebookPen, group: 'main' },
  { route: 'courses', href: '/courses', label: 'Courses', icon: BookOpen, group: 'study' },
  { route: 'tutor', href: '/tutor', label: 'Tutor', icon: Sparkles, group: 'study' },
  { route: 'exams', href: '/exams', label: 'Practice', icon: ClipboardCheck, group: 'study' },
  { route: 'flashcards', href: '/flashcards', label: 'Flashcards', icon: Layers, group: 'study' },
  { route: 'calendar', href: '/calendar', label: 'Calendar', icon: CalendarDays, group: 'study' },
  { route: 'focus', href: '/focus', label: 'Focus', icon: Timer, group: 'study' },
  { route: 'knowledge', href: '/knowledge', label: 'Knowledge', icon: Network, group: 'explore' },
  { route: 'lab', href: '/lab', label: 'Lab', icon: FlaskConical, group: 'explore' },
  { route: 'formulas', href: '/formulas', label: 'Formulas', icon: Sigma, group: 'explore' },
  { route: 'profile', href: '/profile', label: 'Profile', icon: Gem, group: 'insight' },
  { route: 'portfolio', href: '/portfolio', label: 'Portfolio', icon: BookMarked, group: 'insight' },
  { route: 'analytics', href: '/analytics', label: 'Analytics', icon: ChartColumn, group: 'insight' },
  { route: 'settings', href: '/settings', label: 'Settings', icon: Settings, group: 'system' },
];

export const NAV_GROUPS = ['main', 'study', 'explore', 'insight'] as const;

export const GROUP_LABELS: Record<Destination['group'], string | null> = {
  main: null,
  study: 'Study',
  explore: 'Explore',
  insight: 'You',
  system: null,
};

/** Shown in the phone bottom bar; the rest live under "More". */
export const PHONE_PRIMARY_ROUTES = ['index', 'notebooks', 'courses', 'calendar'];

export function destinationByRoute(route: string): Destination | undefined {
  return DESTINATIONS.find((d) => d.route === route);
}

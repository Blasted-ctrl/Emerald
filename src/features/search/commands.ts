import {
  BookOpenCheck,
  BookPlus,
  CalendarPlus,
  ClipboardList,
  ClipboardPlus,
  Clock,
  CircleHelp,
  SquareFunction,
  FilePlus2,
  Library,
  Dumbbell,
  Puzzle,
  Columns2,
  UserCog,
  LayoutList,
  ListPlus,
  MoonStar,
  NotebookPen,
  PanelLeft,
  Timer,
  type LucideIcon,
} from 'lucide-react-native';

import { DESTINATIONS } from '@/features/navigation/destinations';
import { useSettingsStore } from '@/stores/settingsStore';

export type Command = {
  id: string;
  label: string;
  /** Extra words people might type for it. */
  keywords: string;
  icon: LucideIcon;
  /** A route to open, or an action that runs in place. */
  href?: string;
  run?: () => Promise<void> | void;
};

const ACTIONS: Command[] = [
  { id: 'new-notebook', label: 'New notebook', keywords: 'create note page write ink', icon: NotebookPen, href: '/notebook-form' },
  { id: 'import-pdf', label: 'Import a PDF', keywords: 'document add file slides textbook', icon: FilePlus2, href: '/document-form' },
  { id: 'new-course', label: 'New course', keywords: 'create class subject', icon: BookPlus, href: '/course-form' },
  { id: 'new-assignment', label: 'New assignment', keywords: 'task homework deadline due todo', icon: ListPlus, href: '/assignment-form' },
  { id: 'new-exam', label: 'Add an exam date', keywords: 'test midterm final', icon: ClipboardPlus, href: '/exam-form' },
  { id: 'new-event', label: 'New calendar event', keywords: 'lecture class meeting schedule repeat', icon: CalendarPlus, href: '/event-form' },
  { id: 'log-study', label: 'Log study time', keywords: 'session manual hours record', icon: Clock, href: '/session-form' },
  { id: 'stuck', label: 'Why am I stuck?', keywords: 'help diagnose blocked confused problem hint', icon: CircleHelp, href: '/stuck' },
  { id: 'verify', label: 'Check my maths', keywords: 'verify equivalent simplify derivative solve solutions units dimensions', icon: SquareFunction, href: '/verify' },
  { id: 'start-focus', label: 'Start a focus session', keywords: 'pomodoro timer stopwatch concentrate', icon: Timer, href: '/focus' },
  { id: 'open-studio', label: 'Open the Studio', keywords: 'study guide formula sheet glossary faq mind map comparison audio lesson podcast translator build project reverse engineering what if concept dna', icon: Library, href: '/tutor/studio' },
  { id: 'import-syllabus', label: 'Import a syllabus', keywords: 'course outline schedule exams deadlines topics', icon: ClipboardList, href: '/syllabus-import' },
  { id: 'challenges', label: 'Daily challenge and exam campaigns', keywords: 'today puzzle problem set easy medium hard campaign exam plan stages', icon: Puzzle, href: '/challenges' },
  { id: 'workspaces', label: 'Open a saved workspace', keywords: 'split layout lecture homework exam research programming maths template panes side by side', icon: Columns2, href: '/workspaces' },
  { id: 'personalisation', label: 'Tutor preferences and personalisation', keywords: 'depth rigour rigor guided direct examples hints difficulty observations profile what the tutor knows export delete', icon: UserCog, href: '/personalisation' },
  { id: 'drills', label: 'Practise with drills', keywords: 'strategy method notation units graphs estimation literacy', icon: Dumbbell, href: '/drills' },
  { id: 'lessons', label: 'Open lessons', keywords: 'interactive lesson worked example prediction check recall reflection continue resume', icon: BookOpenCheck, href: '/lessons' },
  { id: 'new-lesson', label: 'New lesson', keywords: 'create write interactive lesson blocks', icon: BookOpenCheck, href: '/lessons/edit' },
  { id: 'blueprints', label: 'Exam blueprints', keywords: 'assessment types explain derive spot error predict template', icon: LayoutList, href: '/blueprints' },
  {
    id: 'toggle-theme',
    label: 'Switch between light and dark',
    keywords: 'theme appearance dark mode light mode',
    icon: MoonStar,
    run: () => {
      const { settings, update } = useSettingsStore.getState();
      return update('themePreference', settings.themePreference === 'dark' ? 'light' : 'dark');
    },
  },
  {
    id: 'toggle-sidebar',
    label: 'Collapse or expand the sidebar',
    keywords: 'navigation menu panel hide show',
    icon: PanelLeft,
    run: () => {
      const { settings, update } = useSettingsStore.getState();
      return update('sidebarCollapsed', !settings.sidebarCollapsed);
    },
  },
];

export function allCommands(): Command[] {
  const go = DESTINATIONS.map<Command>((d) => ({
    id: `go-${d.route}`,
    label: `Go to ${d.label}`,
    keywords: d.route,
    icon: d.icon,
    href: d.href,
  }));
  return [...ACTIONS, ...go];
}

/**
 * Every query word must start a word of the label or keywords; earlier and
 * label matches rank higher. Empty query lists the creation actions.
 */
export function matchCommands(query: string, commands: readonly Command[] = allCommands(), limit = 6): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return commands.filter((c) => !c.id.startsWith('go-')).slice(0, limit);
  const scored: { c: Command; score: number }[] = [];
  for (const c of commands) {
    const label = c.label.toLowerCase();
    const hay = `${label} ${c.keywords.toLowerCase()}`.split(/[\s-]+/);
    let score = 0;
    let ok = true;
    for (const w of words) {
      const inLabel = label.split(/\s+/).findIndex((t) => t.startsWith(w));
      if (inLabel >= 0) score += 10 - Math.min(inLabel, 5);
      else if (hay.some((t) => t.startsWith(w))) score += 3;
      else {
        ok = false;
        break;
      }
    }
    if (ok) scored.push({ c, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.c);
}

import {
  Award,
  Bookmark,
  BookOpenText,
  CheckCheck,
  ClipboardCheck,
  FlaskConical,
  FolderKanban,
  Lightbulb,
  MessageSquareText,
  Sigma,
  type LucideIcon,
} from 'lucide-react-native';

import type { PortfolioKind } from '@/database/repositories/portfolio';

export const KIND_ICONS: Record<PortfolioKind, LucideIcon> = {
  solution: CheckCheck,
  derivation: Sigma,
  simulation: FlaskConical,
  project: FolderKanban,
  explanation: MessageSquareText,
  exam: ClipboardCheck,
  breakthrough: Lightbulb,
  research: BookOpenText,
  mastered: Award,
  other: Bookmark,
};

/** "2026-11" style key and its label, for grouping a timeline by month. */
export function monthKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Groups items (already sorted newest first) by calendar month, keeping order. */
export function groupByMonth<T>(items: readonly T[], at: (item: T) => number): { key: string; at: number; items: T[] }[] {
  const out: { key: string; at: number; items: T[] }[] = [];
  for (const item of items) {
    const key = monthKey(at(item));
    const last = out[out.length - 1];
    if (last && last.key === key) last.items.push(item);
    else out.push({ key, at: at(item), items: [item] });
  }
  return out;
}

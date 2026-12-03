import { CircleHelp, Puzzle, Sigma, SquareFunction, Timer, type LucideIcon } from 'lucide-react-native';

import type { PaneKind, WorkspaceTemplate, WorkspaceTool } from '@/database/repositories/workspaces';

export type TemplateInfo = {
  label: string;
  description: string;
  /** What each pane is for; the picker opens on that side until something is chosen. */
  panes: [PaneKind, PaneKind];
  ratio: number;
  tools: WorkspaceTool[];
};

export const TEMPLATES: Record<WorkspaceTemplate, TemplateInfo> = {
  lecture: {
    label: 'Lecture',
    description: 'Slides or the lecture PDF beside your handwritten notes',
    panes: ['document', 'notebook'],
    ratio: 0.5,
    tools: ['focus', 'formulas'],
  },
  homework: {
    label: 'Homework',
    description: 'Your working beside the tutor, with checks for each step',
    panes: ['notebook', 'tutor'],
    ratio: 0.6,
    tools: ['verify', 'stuck', 'focus'],
  },
  exam: {
    label: 'Exam prep',
    description: 'Past paper or notes beside a notebook for timed answers',
    panes: ['document', 'notebook'],
    ratio: 0.45,
    tools: ['focus', 'stuck', 'formulas'],
  },
  research: {
    label: 'Research',
    description: 'Two papers side by side',
    panes: ['document', 'document'],
    ratio: 0.5,
    tools: ['focus'],
  },
  programming: {
    label: 'Programming',
    description: 'The tutor beside a notebook for sketches and traces',
    panes: ['tutor', 'notebook'],
    ratio: 0.5,
    tools: ['focus', 'stuck'],
  },
  math: {
    label: 'Maths',
    description: 'Handwritten working beside the tutor, with the formula library and maths checks',
    panes: ['notebook', 'tutor'],
    ratio: 0.6,
    tools: ['formulas', 'verify', 'stuck'],
  },
};

export const TOOL_INFO: Record<WorkspaceTool, { label: string; icon: LucideIcon; href: '/focus' | '/formulas' | '/verify' | '/stuck' | '/challenges' }> = {
  focus: { label: 'Focus timer', icon: Timer, href: '/focus' },
  formulas: { label: 'Formula library', icon: Sigma, href: '/formulas' },
  verify: { label: 'Check my maths', icon: SquareFunction, href: '/verify' },
  stuck: { label: 'Why am I stuck?', icon: CircleHelp, href: '/stuck' },
  challenges: { label: 'Daily challenge', icon: Puzzle, href: '/challenges' },
};

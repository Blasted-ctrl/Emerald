import { create } from 'zustand';

import { db } from '@/database/client';
import { settingsRepo } from '@/database/repositories/settings';
import { TOOL_DEFAULTS, type InkTool, type PaperTemplate } from '@/features/ink/types';

export type EditorTool =
  | InkTool
  | 'eraser'
  | 'partialEraser'
  | 'lasso'
  | 'text'
  | 'line'
  | 'rect'
  | 'ellipse';

export type InkSettings = {
  tool: EditorTool;
  colors: Record<InkTool, string>;
  widths: Record<InkTool, number>;
  /** Eraser radius in page units. */
  eraserRadius: number;
  /** Shapes are drawn with the pen's colour and width. */
  shapeTool: 'line' | 'rect' | 'ellipse';
  /**
   * When false (default), only a stylus or mouse draws and one finger scrolls.
   * When true, one finger draws and two fingers scroll.
   */
  fingerDrawing: boolean;
  defaultPaper: PaperTemplate;
  textColor: string;
  textSize: number;
  /** What holding the S Pen side button does while writing. */
  penButton: PenButtonAction;
};

export type PenButtonAction = 'eraser' | 'partialEraser' | 'off';

const DEFAULTS: InkSettings = {
  tool: 'pen',
  colors: {
    pen: TOOL_DEFAULTS.pen.color,
    pencil: TOOL_DEFAULTS.pencil.color,
    highlighter: TOOL_DEFAULTS.highlighter.color,
  },
  widths: {
    pen: TOOL_DEFAULTS.pen.width,
    pencil: TOOL_DEFAULTS.pencil.width,
    highlighter: TOOL_DEFAULTS.highlighter.width,
  },
  eraserRadius: 10,
  shapeTool: 'line',
  fingerDrawing: false,
  defaultPaper: 'lined',
  textColor: TOOL_DEFAULTS.pen.color,
  textSize: 22,
  penButton: 'eraser',
};

const KEY = 'ink.settings';

type Store = InkSettings & {
  loaded: boolean;
  load: () => Promise<void>;
  set: (patch: Partial<InkSettings>) => void;
  setColor: (tool: InkTool, color: string) => void;
  setWidth: (tool: InkTool, width: number) => void;
};

let saveTimer: ReturnType<typeof setTimeout> | null = null;

function persist(state: InkSettings) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    settingsRepo.setRaw(db(), KEY, state).catch(() => undefined);
  }, 400);
}

function snapshot(s: Store): InkSettings {
  return {
    tool: s.tool,
    colors: s.colors,
    widths: s.widths,
    eraserRadius: s.eraserRadius,
    shapeTool: s.shapeTool,
    fingerDrawing: s.fingerDrawing,
    defaultPaper: s.defaultPaper,
    textColor: s.textColor,
    textSize: s.textSize,
    penButton: s.penButton,
  };
}

export const useInkSettings = create<Store>((set, get) => ({
  ...DEFAULTS,
  loaded: false,
  load: async () => {
    const saved = await settingsRepo.getRaw<Partial<InkSettings>>(db(), KEY);
    set({
      ...DEFAULTS,
      ...(saved ?? {}),
      colors: { ...DEFAULTS.colors, ...(saved?.colors ?? {}) },
      widths: { ...DEFAULTS.widths, ...(saved?.widths ?? {}) },
      loaded: true,
    });
  },
  set: (patch) => {
    set(patch);
    persist(snapshot(get()));
  },
  setColor: (tool, color) => {
    set((s) => ({ colors: { ...s.colors, [tool]: color } }));
    persist(snapshot(get()));
  },
  setWidth: (tool, width) => {
    set((s) => ({ widths: { ...s.widths, [tool]: width } }));
    persist(snapshot(get()));
  },
}));

export function isInkTool(tool: EditorTool): tool is InkTool {
  return tool === 'pen' || tool === 'pencil' || tool === 'highlighter';
}

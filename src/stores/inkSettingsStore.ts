import { create } from 'zustand';

import { db } from '@/database/client';
import { settingsRepo } from '@/database/repositories/settings';
import { TOOL_DEFAULTS, type InkTool, type PaperTemplate, type PenPreset } from '@/features/ink/types';
import { createId } from '@/utils/id';

export type EditorTool =
  | InkTool
  | 'eraser'
  | 'partialEraser'
  | 'lasso'
  | 'text'
  | 'line'
  | 'rect'
  | 'ellipse'
  /** Picks the colour of ink under the pen, then returns to the last pen. */
  | 'eyedropper'
  /** A pointer trail that fades away and is never saved. */
  | 'laser';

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
  /** Favourite pens, in toolbar order. */
  presets: PenPreset[];
  /** A zig-zag scribbled over ink erases it. */
  scribbleErase: boolean;
  /** Holding the pen still at the end of a stroke straightens it into a line or shape. */
  shapeHold: boolean;
  /** The straightedge is on the page. */
  ruler: boolean;
  /** The last pen-type tool, so the eyedropper can return to it. */
  lastInkTool: InkTool;
};

export type PenButtonAction = 'eraser' | 'partialEraser' | 'off';

export const MAX_PRESETS = 8;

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
  presets: [],
  scribbleErase: true,
  shapeHold: true,
  ruler: false,
  lastInkTool: 'pen',
};

const KEY = 'ink.settings';

type Store = InkSettings & {
  loaded: boolean;
  load: () => Promise<void>;
  set: (patch: Partial<InkSettings>) => void;
  setColor: (tool: InkTool, color: string) => void;
  setWidth: (tool: InkTool, width: number) => void;
  /** Saves the current pen as a favourite. Returns false when it is already saved or the list is full. */
  addPreset: () => boolean;
  removePreset: (id: string) => void;
  applyPreset: (id: string) => void;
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
    presets: s.presets,
    scribbleErase: s.scribbleErase,
    shapeHold: s.shapeHold,
    ruler: s.ruler,
    lastInkTool: s.lastInkTool,
  };
}

/** Keeps only well-formed presets from saved settings. */
export function cleanPresets(raw: unknown): PenPreset[] {
  if (!Array.isArray(raw)) return [];
  const out: PenPreset[] = [];
  for (const p of raw as Partial<PenPreset>[]) {
    if (!p || typeof p.id !== 'string' || typeof p.color !== 'string' || typeof p.width !== 'number') continue;
    if (p.tool !== 'pen' && p.tool !== 'pencil' && p.tool !== 'highlighter') continue;
    if (!(p.width > 0 && p.width < 100)) continue;
    out.push({ id: p.id, tool: p.tool, color: p.color, width: p.width });
  }
  return out.slice(0, MAX_PRESETS);
}

export function samePreset(a: Pick<PenPreset, 'tool' | 'color' | 'width'>, b: Pick<PenPreset, 'tool' | 'color' | 'width'>): boolean {
  return a.tool === b.tool && a.color.toLowerCase() === b.color.toLowerCase() && Math.abs(a.width - b.width) < 0.01;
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
      presets: cleanPresets(saved?.presets),
      // A temporary tool never survives a restart.
      tool: saved?.tool === 'eyedropper' || saved?.tool === 'laser' ? 'pen' : (saved?.tool ?? DEFAULTS.tool),
      loaded: true,
    });
  },
  set: (patch) => {
    const t = patch.tool;
    set(t === 'pen' || t === 'pencil' || t === 'highlighter' ? { ...patch, lastInkTool: t } : patch);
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
  addPreset: () => {
    const s = get();
    const tool: InkTool = isInkTool(s.tool) ? s.tool : s.lastInkTool;
    const next = { tool, color: s.colors[tool], width: s.widths[tool] };
    if (s.presets.length >= MAX_PRESETS || s.presets.some((p) => samePreset(p, next))) return false;
    set({ presets: [...s.presets, { id: createId(), ...next }] });
    persist(snapshot(get()));
    return true;
  },
  removePreset: (id) => {
    set((s) => ({ presets: s.presets.filter((p) => p.id !== id) }));
    persist(snapshot(get()));
  },
  applyPreset: (id) => {
    const p = get().presets.find((x) => x.id === id);
    if (!p) return;
    set((s) => ({
      tool: p.tool,
      lastInkTool: p.tool,
      colors: { ...s.colors, [p.tool]: p.color },
      widths: { ...s.widths, [p.tool]: p.width },
    }));
    persist(snapshot(get()));
  },
}));

export function isInkTool(tool: EditorTool): tool is InkTool {
  return tool === 'pen' || tool === 'pencil' || tool === 'highlighter';
}

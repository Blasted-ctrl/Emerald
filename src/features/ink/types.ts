/**
 * Ink model shared by notebooks and PDF annotations.
 *
 * Coordinates are "page units": every page is 1000 units wide and as tall as
 * its aspect ratio requires (A4 portrait is 1414). Ink is therefore
 * independent of zoom, screen density and orientation, and PDF annotations
 * stay anchored to the page they were written on.
 */
export const PAGE_WIDTH = 1000;
export const A4_HEIGHT = Math.round(PAGE_WIDTH * Math.SQRT2); // 1414

export type InkTool = 'pen' | 'pencil' | 'highlighter';

export type BBox = { minX: number; minY: number; maxX: number; maxY: number };

export type InkStroke = {
  id: string;
  tool: InkTool;
  color: string;
  /** Nominal width in page units at full pressure. */
  width: number;
  opacity: number;
  /** Flat triples: x, y, pressure (0..1). */
  points: number[];
  bbox: BBox;
  /** Paint order within the page. */
  z: number;
  createdAt: number;
};

export type StrokeStyle = Pick<InkStroke, 'tool' | 'color' | 'width' | 'opacity'>;

/** Pressure used when the input device does not report any (finger, mouse). */
export const DEFAULT_PRESSURE = 0.5;

export type TextElement = {
  id: string;
  kind: 'text';
  x: number;
  y: number;
  width: number;
  text: string;
  fontSize: number;
  color: string;
  z: number;
};

/**
 * A picture placed on a notebook page. `file` is relative to the app's
 * document directory. (x, y, width, height) is the unrotated box; `rotation`
 * (radians, clockwise on screen) turns it about its centre. Images sit under
 * the ink so handwriting stays readable on top of them.
 */
export type ImageElement = {
  id: string;
  kind: 'image';
  file: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  z: number;
};

/** A favourite pen: one tap restores the tool, colour and width. */
export type PenPreset = { id: string; tool: InkTool; color: string; width: number };

export type PaperTemplate =
  | 'blank'
  | 'lined'
  | 'grid'
  | 'dotted'
  | 'engineering'
  | 'cornell'
  | 'isometric';

export const PAPER_TEMPLATES: readonly { id: PaperTemplate; label: string }[] = [
  { id: 'blank', label: 'Blank' },
  { id: 'lined', label: 'Lined' },
  { id: 'grid', label: 'Grid' },
  { id: 'dotted', label: 'Dotted' },
  { id: 'engineering', label: 'Engineering' },
  { id: 'cornell', label: 'Cornell' },
  { id: 'isometric', label: 'Isometric' },
];

/** Ink colours tuned for white paper. */
export const INK_COLORS = [
  { id: 'black', value: '#1B1F24', label: 'Black' },
  { id: 'blue', value: '#1D4ED8', label: 'Blue' },
  { id: 'red', value: '#C2261D', label: 'Red' },
  { id: 'green', value: '#047857', label: 'Green' },
  { id: 'purple', value: '#6D28D9', label: 'Purple' },
  { id: 'orange', value: '#C2410C', label: 'Orange' },
] as const;

export const HIGHLIGHTER_COLORS = [
  { id: 'yellow', value: '#FACC15', label: 'Yellow' },
  { id: 'green', value: '#4ADE80', label: 'Green' },
  { id: 'blue', value: '#60A5FA', label: 'Blue' },
  { id: 'pink', value: '#F472B6', label: 'Pink' },
  { id: 'orange', value: '#FB923C', label: 'Orange' },
] as const;

export const TOOL_DEFAULTS: Record<InkTool, { width: number; opacity: number; color: string }> = {
  pen: { width: 3.2, opacity: 1, color: INK_COLORS[0].value },
  pencil: { width: 2.4, opacity: 0.82, color: '#3A3F45' },
  highlighter: { width: 18, opacity: 0.32, color: HIGHLIGHTER_COLORS[0].value },
};

export const WIDTH_PRESETS: Record<InkTool, readonly number[]> = {
  pen: [1.8, 3.2, 5, 8],
  pencil: [1.4, 2.4, 4],
  highlighter: [10, 18, 28],
};

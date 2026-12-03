import type { MindNode } from '../validate/read';

/**
 * Tidy left-to-right tree layout: each leaf gets its own row, a parent sits
 * at the vertical middle of its children, depth sets the column. Pure and
 * deterministic, so the same map always draws the same way.
 */

export type PlacedNode = { id: string; label: string; note: string; depth: number; x: number; y: number; leaf: boolean };
export type PlacedEdge = { from: string; to: string; x1: number; y1: number; x2: number; y2: number };
export type MindLayout = { nodes: PlacedNode[]; edges: PlacedEdge[]; width: number; height: number };

export const MIND_LAYOUT = { nodeWidth: 168, nodeHeight: 44, columnGap: 48, rowGap: 14, padding: 16 } as const;

export function layoutMindMap(root: MindNode, opts: Partial<typeof MIND_LAYOUT> = {}): MindLayout {
  const o = { ...MIND_LAYOUT, ...opts };
  const nodes: PlacedNode[] = [];
  const edges: PlacedEdge[] = [];
  let row = 0;
  let maxDepth = 0;
  const rowPitch = o.nodeHeight + o.rowGap;

  const place = (n: MindNode, depth: number): PlacedNode => {
    maxDepth = Math.max(maxDepth, depth);
    const x = o.padding + depth * (o.nodeWidth + o.columnGap);
    if (!n.children.length) {
      const leaf: PlacedNode = { id: n.id, label: n.label, note: n.note, depth, x, y: o.padding + row * rowPitch, leaf: true };
      row++;
      nodes.push(leaf);
      return leaf;
    }
    const kids = n.children.map((c) => place(c, depth + 1));
    const y = (kids[0]!.y + kids[kids.length - 1]!.y) / 2;
    const placed: PlacedNode = { id: n.id, label: n.label, note: n.note, depth, x, y, leaf: false };
    nodes.push(placed);
    for (const k of kids) {
      edges.push({ from: n.id, to: k.id, x1: x + o.nodeWidth, y1: y + o.nodeHeight / 2, x2: k.x, y2: k.y + o.nodeHeight / 2 });
    }
    return placed;
  };

  place(root, 0);
  return {
    nodes,
    edges,
    width: o.padding * 2 + (maxDepth + 1) * o.nodeWidth + maxDepth * o.columnGap,
    height: o.padding * 2 + Math.max(1, row) * rowPitch - o.rowGap,
  };
}

/** Splits a label into at most two lines of about `perLine` characters, for SVG text. */
export function wrapLabel(label: string, perLine = 20): string[] {
  const words = label.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if (line && line.length + 1 + w.length > perLine) {
      lines.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) lines.push(line);
  if (lines.length <= 2) return lines;
  const second = lines.slice(1).join(' ');
  return [lines[0]!, second.length > perLine ? `${second.slice(0, perLine - 1).trimEnd()}…` : second];
}

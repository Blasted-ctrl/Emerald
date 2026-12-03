import { inkRepo } from '@/database/repositories/ink';
import { noteLinksRepo, type ResolvedLink } from '@/database/repositories/noteLinks';
import type { SqlDatabase } from '@/database/types';

import type { ExportFile } from './dataExport';

/**
 * Notebooks as Markdown, plus a graph of how notes and concepts connect.
 *
 * Handwriting has no text form, so a notebook's Markdown holds what does:
 * typed text in reading order, bookmarks as headings, pictures (copied next
 * to the Markdown), links and backlinks, and a note of how much handwriting
 * each page has. The PDF export is still the faithful copy of the pages.
 */

/** A file copied into the export from the app's document folder. */
export type ExportAsset = { name: string; source: string };

export type NotesExport = { files: ExportFile[]; assets: ExportAsset[] };

const NOTES = 'notes/';
const ASSETS = 'notes/assets/';
const GRAPH = 'graph/';

type NotebookRow = { id: string; title: string; course: string | null; created_at: number; updated_at: number };
type PageRow = { id: string; notebook_id: string; position: number };
type BookmarkRow = { page_id: string; title: string };

const iso = (ms: number) => new Date(ms).toISOString();

/** File-name-safe slug, unique within `used`. */
function slugFor(title: string, used: Set<string>): string {
  const base =
    title
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 60) || 'untitled';
  let slug = base;
  for (let i = 2; used.has(slug); i++) slug = `${base}-${i}`;
  used.add(slug);
  return slug;
}

/** Escapes text that Markdown would otherwise read as formatting at the start of a line or inside link text. */
export function mdText(text: string): string {
  return text
    .replace(/([\\`*_[\]<>])/g, '\\$1')
    .replace(/^(\s*)([#>+-])(\s)/gm, '$1\\$2$3')
    .replace(/^(\s*\d+)\.(\s)/gm, '$1\\.$2');
}

/** Destination of a Markdown link: spaces and parentheses would end it early. */
function mdHref(href: string): string {
  return href.replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');
}

function pageAnchor(index: number): string {
  return `page-${index + 1}`;
}

async function tableExists(db: SqlDatabase, name: string): Promise<boolean> {
  return !!(await db.getFirstAsync("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", [name]));
}

export async function buildNotesExport(db: SqlDatabase): Promise<NotesExport> {
  if (!(await tableExists(db, 'note_links'))) return { files: [], assets: [] };
  const notebooks = await db.getAllAsync<NotebookRow>(
    `SELECT n.id, n.title, c.name AS course, n.created_at, n.updated_at
     FROM notebooks n LEFT JOIN courses c ON c.id = n.course_id
     WHERE n.deleted_at IS NULL ORDER BY n.title COLLATE NOCASE, n.created_at`,
  );
  const used = new Set<string>();
  const slug = new Map(notebooks.map((n) => [n.id, slugFor(n.title, used)]));
  const links = await noteLinksRepo.all(db);
  const files: ExportFile[] = [];
  const assets: ExportAsset[] = [];
  const assetNames = new Map<string, string>();

  const assetFor = (file: string): string => {
    let name = assetNames.get(file);
    if (!name) {
      name = file.split('/').pop() || 'image';
      for (let i = 2; [...assetNames.values()].includes(name); i++) name = `${i}-${file.split('/').pop()}`;
      assetNames.set(file, name);
      assets.push({ name: ASSETS + name, source: file });
    }
    return `assets/${name}`;
  };

  const linkHref = (l: ResolvedLink): string | null => {
    const t = l.target;
    if (t.kind === 'url') return t.url;
    if (t.kind === 'document' || l.missing) return null;
    const target = l.targetNotebookId ? slug.get(l.targetNotebookId) : undefined;
    if (!target) return null;
    return t.kind === 'page' && l.targetPageIndex != null ? `${target}.md#${pageAnchor(l.targetPageIndex)}` : `${target}.md`;
  };

  const linkLine = (l: ResolvedLink): string => {
    const text = mdText(l.label.trim() || l.targetTitle);
    const href = linkHref(l);
    const note = l.missing ? ' (no longer exists)' : l.trashed ? ' (in the trash)' : l.target.kind === 'document' ? ' (PDF)' : '';
    return href ? `- [${text}](${mdHref(href)})${note}` : `- ${text}${note}`;
  };

  for (const nb of notebooks) {
    const pages = await db.getAllAsync<PageRow>(
      'SELECT id, notebook_id, position FROM notebook_pages WHERE notebook_id = ? ORDER BY position',
      [nb.id],
    );
    const bookmarks = new Map(
      (
        await db.getAllAsync<BookmarkRow>('SELECT page_id, title FROM page_bookmarks WHERE notebook_id = ?', [nb.id])
      ).map((b) => [b.page_id, b.title.trim()]),
    );
    const outgoing = links.filter((l) => l.sourceNotebookId === nb.id);
    const lines = [`# ${mdText(nb.title)}`, ''];
    lines.push([nb.course && `Course: ${mdText(nb.course)}`, `Created: ${iso(nb.created_at)}`, `Updated: ${iso(nb.updated_at)}`].filter(Boolean).join(' · '), '');

    if (bookmarks.size) {
      lines.push('## Outline', '');
      pages.forEach((p, i) => {
        if (!bookmarks.has(p.id)) return;
        lines.push(`- [${mdText(bookmarks.get(p.id) || `Page ${i + 1}`)}](#${pageAnchor(i)})`);
      });
      lines.push('');
    }

    let i = 0;
    for (const page of pages) {
      const ink = await inkRepo.load(db, { kind: 'notebook', pageId: page.id });
      const heading = bookmarks.get(page.id);
      lines.push(`<a id="${pageAnchor(i)}"></a>`, '');
      lines.push(heading ? `## ${mdText(heading)} (page ${i + 1})` : `## Page ${i + 1}`, '');
      // Reading order: top to bottom, then left to right for items on the same line.
      const texts = [...ink.texts].sort((a, b) => (Math.abs(a.y - b.y) < 12 ? a.x - b.x : a.y - b.y));
      for (const t of texts) {
        const body = t.text.trim();
        if (body) lines.push(mdText(body), '');
      }
      for (const img of [...ink.images].sort((a, b) => a.y - b.y || a.x - b.x)) {
        lines.push(`![Picture](${mdHref(assetFor(img.file))})`, '');
      }
      if (ink.strokes.length) {
        lines.push(`_Handwriting: ${ink.strokes.length} ${ink.strokes.length === 1 ? 'stroke' : 'strokes'}. Export the notebook as PDF to see it._`, '');
      }
      const pageLinks = outgoing.filter((l) => l.sourcePageId === page.id);
      if (pageLinks.length) {
        lines.push('Links:', '', ...pageLinks.map(linkLine), '');
      }
      if (!texts.length && !ink.images.length && !ink.strokes.length && !pageLinks.length) lines.push('_Empty page._', '');
      i++;
    }

    const backlinks = links.filter(
      (l) => l.targetNotebookId === nb.id && l.sourceNotebookId !== nb.id && !l.sourceTrashed && slug.has(l.sourceNotebookId),
    );
    if (backlinks.length) {
      lines.push('## Linked from', '');
      for (const l of backlinks) {
        const src = slug.get(l.sourceNotebookId)!;
        lines.push(`- [${mdText(l.sourceTitle)}, page ${l.sourcePageIndex + 1}](${mdHref(`${src}.md#${pageAnchor(l.sourcePageIndex)}`)})`);
      }
      lines.push('');
    }
    files.push({ name: `${NOTES}${slug.get(nb.id)}.md`, text: lines.join('\n') });
  }

  files.push(...(await buildGraphExport(db, links)));
  return { files, assets };
}

// ---------------------------------------------------------------------------
// Graph

export type GraphNode = { id: string; type: 'notebook' | 'document' | 'web' | 'concept'; label: string; course?: string | null };
export type GraphEdge = { source: string; target: string; type: string; label?: string; page?: number | null };
export type Graph = { nodes: GraphNode[]; edges: GraphEdge[] };

/** Notebooks, PDFs and web pages joined by note links, and concepts joined by the knowledge graph's edges. */
export async function buildGraph(db: SqlDatabase, links?: ResolvedLink[]): Promise<Graph> {
  const nodes = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];
  const all = links ?? (await noteLinksRepo.all(db));
  for (const l of all) {
    if (l.sourceTrashed || l.missing) continue;
    const source = `notebook:${l.sourceNotebookId}`;
    if (!nodes.has(source)) nodes.set(source, { id: source, type: 'notebook', label: l.sourceTitle });
    let target: string;
    if (l.target.kind === 'url') {
      target = `web:${l.target.url}`;
      if (!nodes.has(target)) nodes.set(target, { id: target, type: 'web', label: l.target.url });
    } else if (l.target.kind === 'document') {
      target = `document:${l.target.id}`;
      if (!nodes.has(target)) nodes.set(target, { id: target, type: 'document', label: l.targetTitle.replace(/, page \d+$/, '') });
    } else {
      if (!l.targetNotebookId) continue;
      target = `notebook:${l.targetNotebookId}`;
      if (!nodes.has(target)) nodes.set(target, { id: target, type: 'notebook', label: l.targetTitle.replace(/, page \d+$/, '') });
    }
    edges.push({
      source,
      target,
      type: 'links_to',
      label: l.label || undefined,
      page: l.target.kind === 'url' ? null : l.targetPageIndex,
    });
  }
  if ((await tableExists(db, 'concepts')) && (await tableExists(db, 'concept_edges'))) {
    const concepts = await db.getAllAsync<{ id: string; name: string; course: string | null }>(
      'SELECT k.id, k.name, c.name AS course FROM concepts k LEFT JOIN courses c ON c.id = k.course_id ORDER BY k.name',
    );
    for (const c of concepts) nodes.set(`concept:${c.id}`, { id: `concept:${c.id}`, type: 'concept', label: c.name, course: c.course });
    const cedges = await db.getAllAsync<{ from_id: string; to_id: string; type: string }>(
      "SELECT from_id, to_id, type FROM concept_edges WHERE status != 'rejected' ORDER BY created_at",
    );
    for (const e of cedges) edges.push({ source: `concept:${e.from_id}`, target: `concept:${e.to_id}`, type: e.type });
  }
  return { nodes: [...nodes.values()], edges };
}

const xml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

/** GraphML, which Gephi, yEd and Cytoscape open directly. */
export function toGraphML(graph: Graph): string {
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<graphml xmlns="http://graphml.graphdrawing.org/xmlns">',
    '  <key id="label" for="node" attr.name="label" attr.type="string"/>',
    '  <key id="type" for="node" attr.name="type" attr.type="string"/>',
    '  <key id="course" for="node" attr.name="course" attr.type="string"/>',
    '  <key id="etype" for="edge" attr.name="type" attr.type="string"/>',
    '  <key id="elabel" for="edge" attr.name="label" attr.type="string"/>',
    '  <key id="page" for="edge" attr.name="page" attr.type="int"/>',
    '  <graph id="emerald" edgedefault="directed">',
  ];
  for (const n of graph.nodes) {
    out.push(`    <node id="${xml(n.id)}">`);
    out.push(`      <data key="label">${xml(n.label)}</data>`);
    out.push(`      <data key="type">${n.type}</data>`);
    if (n.course) out.push(`      <data key="course">${xml(n.course)}</data>`);
    out.push('    </node>');
  }
  graph.edges.forEach((e, i) => {
    out.push(`    <edge id="e${i}" source="${xml(e.source)}" target="${xml(e.target)}">`);
    out.push(`      <data key="etype">${xml(e.type)}</data>`);
    if (e.label) out.push(`      <data key="elabel">${xml(e.label)}</data>`);
    if (e.page != null) out.push(`      <data key="page">${e.page + 1}</data>`);
    out.push('    </edge>');
  });
  out.push('  </graph>', '</graphml>', '');
  return out.join('\n');
}

async function buildGraphExport(db: SqlDatabase, links: ResolvedLink[]): Promise<ExportFile[]> {
  const graph = await buildGraph(db, links);
  if (!graph.nodes.length) return [];
  return [
    { name: `${GRAPH}graph.json`, text: JSON.stringify(graph, null, 2) + '\n' },
    { name: `${GRAPH}graph.graphml`, text: toGraphML(graph) },
  ];
}

/**
 * @jest-environment node
 */
import { inkRepo } from '@/database/repositories/ink';
import { noteLinksRepo } from '@/database/repositories/noteLinks';
import { notebooksRepo } from '@/database/repositories/notebooks';
import { notesLibraryRepo } from '@/database/repositories/notesLibrary';
import { pageBookmarksRepo } from '@/database/repositories/pageBookmarks';
import type { InkStroke, TextElement } from '@/features/ink/types';
import { buildGraph, buildNotesExport, mdText, toGraphML } from '@/services/backup/notesExport';

import { createTestDb, type NodeSqlDatabase } from '../helpers/nodeDb';

async function notebook(db: NodeSqlDatabase, title: string, pages = 1) {
  const id = await notebooksRepo.create(db, { title, courseId: null, paperTemplate: 'lined' });
  for (let i = 1; i < pages; i++) await notebooksRepo.addPage(db, id, 'lined');
  const list = await notebooksRepo.listPages(db, id);
  return { id, pages: list.map((p) => p.id) };
}

const text = (id: string, x: number, y: number, body: string): TextElement => ({
  id,
  kind: 'text',
  x,
  y,
  width: 400,
  text: body,
  fontSize: 24,
  color: '#000000',
  z: 1,
});

const stroke = (id: string): InkStroke => ({
  id,
  tool: 'pen',
  color: '#000000',
  width: 3,
  opacity: 1,
  points: [10, 10, 0.5, 20, 20, 0.5],
  bbox: { minX: 10, minY: 10, maxX: 20, maxY: 20 },
  z: 1,
  createdAt: 1,
});

async function library() {
  const db = await createTestDb();
  const eig = await notebook(db, 'Eigenvalues', 2);
  const lin = await notebook(db, 'Linear maps');
  const p0 = { kind: 'notebook' as const, pageId: eig.pages[0]! };
  // Out of order on purpose: export is in reading order.
  await inkRepo.upsertText(db, p0, text('t2', 50, 400, 'Then solve det(A - λI) = 0'));
  await inkRepo.upsertText(db, p0, text('t1', 50, 100, '# not a heading, just typed'));
  await inkRepo.addStrokes(db, p0, [stroke('s1'), stroke('s2')]);
  await inkRepo.upsertImage(db, p0, {
    id: 'i1',
    kind: 'image',
    file: 'notebook-images/board.jpg',
    x: 0,
    y: 600,
    width: 300,
    height: 200,
    rotation: 0,
    z: 2,
  });
  await pageBookmarksRepo.set(db, eig.pages[1]!, 'Worked example');
  await noteLinksRepo.create(db, {
    sourceNotebookId: eig.id,
    sourcePageId: eig.pages[0]!,
    region: { x: 40, y: 90, width: 200, height: 60 },
    target: { kind: 'notebook', id: lin.id },
  });
  await noteLinksRepo.create(db, {
    sourceNotebookId: eig.id,
    sourcePageId: eig.pages[0]!,
    target: { kind: 'url', url: 'https://en.wikipedia.org/wiki/Eigenvalues_and_eigenvectors' },
    label: 'Wikipedia (overview)',
  });
  await noteLinksRepo.create(db, {
    sourceNotebookId: lin.id,
    sourcePageId: lin.pages[0]!,
    target: { kind: 'page', id: eig.pages[1]! },
  });
  return { db, eig, lin };
}

describe('Markdown export of notebooks', () => {
  it('writes typed text in reading order, bookmarks as headings, pictures, links and backlinks', async () => {
    const { db } = await library();
    const { files, assets } = await buildNotesExport(db);
    const md = files.find((f) => f.name === 'notes/eigenvalues.md')!.text;

    expect(md).toMatch(/^# Eigenvalues\n/);
    expect(md).toContain('## Outline\n\n- [Worked example](#page-2)');
    expect(md).toContain('## Page 1');
    expect(md).toContain('## Worked example (page 2)');
    // Typed text: escaped so it stays text, and top to bottom.
    const first = md.indexOf('\\# not a heading, just typed');
    const second = md.indexOf('Then solve det(A - λI) = 0');
    expect(first).toBeGreaterThan(0);
    expect(second).toBeGreaterThan(first);
    expect(md).toContain('![Picture](assets/board.jpg)');
    expect(md).toContain('_Handwriting: 2 strokes.');
    expect(md).toContain('- [Linear maps](linear-maps.md)');
    expect(md).toContain('- [Wikipedia (overview)](https://en.wikipedia.org/wiki/Eigenvalues_and_eigenvectors)');
    expect(md).toContain('## Linked from\n\n- [Linear maps, page 1](linear-maps.md#page-1)');
    expect(md).toContain('_Empty page._');

    const lin = files.find((f) => f.name === 'notes/linear-maps.md')!.text;
    expect(lin).toContain('- [Eigenvalues, page 2](eigenvalues.md#page-2)');
    expect(lin).toContain('## Linked from\n\n- [Eigenvalues, page 1](eigenvalues.md#page-1)');

    expect(assets).toEqual([{ name: 'notes/assets/board.jpg', source: 'notebook-images/board.jpg' }]);
  });

  it('leaves out notebooks in the trash and links from them', async () => {
    const { db, lin } = await library();
    await notesLibraryRepo.trash(db, [{ kind: 'notebook', id: lin.id }]);
    const { files } = await buildNotesExport(db);
    expect(files.map((f) => f.name).filter((n) => n.startsWith('notes/'))).toEqual(['notes/eigenvalues.md']);
    const md = files.find((f) => f.name === 'notes/eigenvalues.md')!.text;
    expect(md).not.toContain('## Linked from');
  });

  it('escapes Markdown in user text', () => {
    expect(mdText('a *b* [c](d) <e>')).toBe('a \\*b\\* \\[c\\](d) \\<e\\>');
    expect(mdText('- item\n1. first')).toBe('\\- item\n1\\. first');
  });
});

describe('graph export', () => {
  it('joins notebooks, web pages and concepts', async () => {
    const { db, eig, lin } = await library();
    await db.runAsync(
      "INSERT INTO concepts (id, name, created_at, updated_at) VALUES ('k1', 'Eigenvalue', 1, 1), ('k2', 'Determinant', 1, 1)",
    );
    await db.runAsync(
      "INSERT INTO concept_edges (id, from_id, to_id, type, explanation, created_at, updated_at) VALUES ('e1', 'k2', 'k1', 'prerequisite_of', 'det(A - λI)', 1, 1)",
    );
    const graph = await buildGraph(db);
    expect(graph.nodes.map((n) => n.id).sort()).toEqual(
      [
        `notebook:${eig.id}`,
        `notebook:${lin.id}`,
        'web:https://en.wikipedia.org/wiki/Eigenvalues_and_eigenvectors',
        'concept:k1',
        'concept:k2',
      ].sort(),
    );
    expect(graph.edges).toContainEqual({ source: `notebook:${lin.id}`, target: `notebook:${eig.id}`, type: 'links_to', label: undefined, page: 1 });
    expect(graph.edges).toContainEqual({ source: 'concept:k2', target: 'concept:k1', type: 'prerequisite_of' });

    const xml = toGraphML(graph);
    expect(xml).toContain('<graph id="emerald" edgedefault="directed">');
    expect(xml).toContain('<data key="label">Linear maps</data>');
    expect(xml).toContain('<data key="etype">prerequisite_of</data>');
    expect(xml.match(/<edge /g)).toHaveLength(graph.edges.length);
  });

  it('is written to graph/ in the notes export', async () => {
    const { db } = await library();
    const { files } = await buildNotesExport(db);
    const json = JSON.parse(files.find((f) => f.name === 'graph/graph.json')!.text);
    expect(json.edges).toHaveLength(3);
    expect(files.some((f) => f.name === 'graph/graph.graphml')).toBe(true);
  });
});

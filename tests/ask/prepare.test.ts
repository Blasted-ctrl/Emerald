/**
 * @jest-environment node
 */
import { askAction } from '@/features/ask/actions';
import { askContent, AskUnavailable, prepareAsk, type Renderers } from '@/features/ask/prepare';
import { extractCitationNumbers, mapCitations } from '@/features/sources/citations';
import { indexItem } from '@/features/sources/indexer';

import { createTestDb, type NodeSqlDatabase } from '../helpers/nodeDb';
import { addDocument, addFolder, addNotebook } from '../sources/helpers';

let db: NodeSqlDatabase;
const rendered: string[] = [];
const renderers: Renderers = {
  region: async (pageId) => {
    rendered.push(`region:${pageId}`);
    return 'data:image/jpeg;base64,AAAA';
  },
  page: async (pageId) => {
    rendered.push(`page:${pageId}`);
    return 'data:image/jpeg;base64,BBBB';
  },
};

beforeEach(async () => {
  db = await createTestDb();
  rendered.length = 0;
});

async function folderWithMaterial() {
  const folderId = await addFolder(db, 'signals');
  const docId = await addDocument(db, 'Textbook', ['Intro to systems.', 'The Laplace transform turns derivatives into multiplication by s.'], { folderId });
  await indexItem(db, { kind: 'document', refId: docId });
  return { folderId, docId };
}

describe('prepareAsk', () => {
  it('sends a selection as image [1] and related folder material as [2]', async () => {
    const { folderId, docId } = await folderWithMaterial();
    const { id: notebookId, pageId } = await addNotebook(db, 'Lecture 4', [], { folderId });
    const prepared = await prepareAsk(db, {
      scope: { kind: 'selection', notebookId, pageId, pageIndex: 0, anchor: { x: 10, y: 10, width: 200, height: 80 } },
      action: askAction('explain'),
      question: 'Why does the Laplace transform help with derivatives?',
      renderers,
    });
    expect(rendered).toEqual([`region:${pageId}`]);
    expect(prepared.refs[0]).toMatchObject({ n: 1, kind: 'notebook', refId: notebookId, origin: 'selection-image', pageId });
    expect(prepared.refs[1]).toMatchObject({ n: 2, kind: 'document', refId: docId, pageIndex: 1 });
    expect(prepared.text).toContain('[2] Textbook, page 2 (PDF text)');
    expect(prepared.scopeLabel).toBe('a selected region on page 1 of "Lecture 4"');

    const parts = askContent(prepared, askAction('explain'), 'Why?');
    expect(parts.map((p) => p.type)).toEqual(['text', 'text', 'image', 'text']);
    // Every number in the request maps back to a page the app can open.
    const sent = parts.filter((p) => p.type === 'text').map((p) => (p as { text: string }).text).join('\n');
    const m = mapCitations(sent, prepared.refs);
    expect(m.unknown).toEqual([]);
    expect(extractCitationNumbers(sent)).toEqual([1, 2]);
  });

  it('uses the typed text of a notebook and indexes it on the spot', async () => {
    const { id: notebookId } = await addNotebook(db, 'Typed', ['Bode plots show gain against frequency.', 'Nyquist criterion for stability.']);
    const prepared = await prepareAsk(db, {
      scope: { kind: 'notebook', notebookId },
      action: askAction('study_guide'),
      question: '',
      renderers,
    });
    expect(rendered).toEqual([]);
    expect(prepared.images).toEqual([]);
    expect(prepared.strategy).toBe('full');
    expect(prepared.text).toContain('Bode plots');
    expect(prepared.refs[0]).toMatchObject({ n: 1, kind: 'notebook', refId: notebookId, origin: 'typed-notes' });
  });

  it('sends page images for a handwriting-only notebook', async () => {
    const { id: notebookId, pageId } = await addNotebook(db, 'Ink only', []);
    const prepared = await prepareAsk(db, { scope: { kind: 'notebook', notebookId }, action: askAction('explain'), question: '', renderers });
    expect(prepared.strategy).toBe('images');
    expect(prepared.images).toHaveLength(1);
    expect(prepared.refs[0]).toMatchObject({ n: 1, pageId, origin: 'page-image' });
  });

  it('answers over a folder with retrieval and refuses an empty folder', async () => {
    const { folderId } = await folderWithMaterial();
    const prepared = await prepareAsk(db, {
      scope: { kind: 'folder', folderId, title: 'Signals' },
      action: askAction('question'),
      question: 'Laplace derivatives',
      renderers,
    });
    expect(prepared.refs.length).toBeGreaterThan(0);
    expect(prepared.scopeLabel).toBe('the folder "Signals"');

    const empty = await addFolder(db, 'empty');
    await expect(prepareAsk(db, { scope: { kind: 'folder', folderId: empty, title: 'Empty' }, action: askAction('explain'), question: '', renderers })).rejects.toBeInstanceOf(
      AskUnavailable,
    );
  });

  it('page scope includes the page text under [1] and does not repeat that page as related material', async () => {
    const { id: notebookId, pageId } = await addNotebook(db, 'Mixed', ['Transfer function H(s) = Y(s)/X(s)']);
    const prepared = await prepareAsk(db, {
      scope: { kind: 'page', notebookId, pageId, pageIndex: 0 },
      action: askAction('check'),
      question: 'transfer function',
      renderers,
    });
    expect(prepared.text).toContain('[1] Mixed, notebook page 1 (typed notes)');
    expect(prepared.refs).toHaveLength(1);
  });
});

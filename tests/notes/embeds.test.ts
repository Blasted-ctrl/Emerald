/**
 * @jest-environment node
 */
import { flashcardsRepo } from '@/database/repositories/flashcards';
import { lessonsRepo } from '@/database/repositories/lessons';
import { notebooksRepo } from '@/database/repositories/notebooks';
import { pageEmbedsRepo } from '@/database/repositories/pageEmbeds';
import { STARTER_LESSON } from '@/features/lessons/starter';
import { EMBED_HEIGHT, EMBED_HOTSPOT_PREFIX, EMBED_MARGIN, EMBED_WIDTH, embedHotspots, nudgeEmbed, placeEmbed } from '@/features/notebooks/embeds/layout';

import { createTestDb, type NodeSqlDatabase } from '../helpers/nodeDb';

const T = new Date(2026, 10, 3, 10).getTime();
const W = 1000;
const H = 1414;

async function setup() {
  const db = await createTestDb();
  const nb = await notebooksRepo.create(db, { title: 'Circuits', courseId: null, paperTemplate: 'lined' });
  const [page] = await notebooksRepo.listPages(db, nb);
  return { db, nb, pageId: page!.id };
}

async function targets(db: NodeSqlDatabase) {
  const lesson = await lessonsRepo.create(db, { ...STARTER_LESSON, courseId: null, conceptId: null }, T);
  await db.runAsync("INSERT INTO formulas (id, name, expression, purpose, created_at, updated_at) VALUES ('f1', 'Resonance', '\\omega_0 = 1/\\sqrt{LC}', 'Where reactances cancel', ?, ?)", [T, T]);
  await db.runAsync("INSERT INTO flashcard_decks (id, name, created_at, updated_at) VALUES ('d1', 'Circuits deck', ?, ?)", [T, T]);
  await flashcardsRepo.createCards(db, 'd1', [{ front: 'Q', back: 'A' }, { front: 'Q2', back: 'A2' }], T);
  await db.runAsync("INSERT INTO lab_experiments (id, kind, title, schema, created_at, updated_at) VALUES ('x1', 'rlc', 'My RLC', '{}', ?, ?)", [T, T]);
  return { lesson };
}

const box = (x: number, y: number) => ({ x, y, width: EMBED_WIDTH, height: EMBED_HEIGHT });

describe('embedded blocks on pages', () => {
  it('places a card for each kind and shows what it points at', async () => {
    const { db, nb, pageId } = await setup();
    const { lesson } = await targets(db);
    const at = { notebookId: nb, pageId, ...box(600, 40) };
    await pageEmbedsRepo.create(db, { ...at, kind: 'lesson', targetId: lesson }, T + 1);
    await pageEmbedsRepo.create(db, { ...at, kind: 'formula', targetId: 'f1' }, T + 2);
    await pageEmbedsRepo.create(db, { ...at, kind: 'flashcard_deck', targetId: 'd1' }, T + 3);
    await pageEmbedsRepo.create(db, { ...at, kind: 'lab_experiment', targetId: 'x1' }, T + 4);
    await pageEmbedsRepo.create(db, { ...at, kind: 'lab_entry', targetId: 'rlc-circuit' }, T + 5);
    const list = await pageEmbedsRepo.forNotebook(db, nb);
    expect(list.map((e) => [e.kind, e.title, e.detail, e.missing])).toEqual([
      ['lesson', STARTER_LESSON.title, `${STARTER_LESSON.content.blocks.length} blocks`, false],
      ['formula', 'Resonance', 'Where reactances cancel', false],
      ['flashcard_deck', 'Circuits deck', '2 cards', false],
      ['lab_experiment', 'My RLC', 'Saved experiment', false],
      ['lab_entry', expect.any(String), expect.any(String), false],
    ]);
    expect(list.find((e) => e.kind === 'lab_experiment')!.labKind).toBe('rlc');
  });

  it('never touches the ink and refuses targets or pages that do not exist', async () => {
    const { db, nb, pageId } = await setup();
    await db.runAsync(
      "INSERT INTO strokes (id, page_id, tool, color, width, points, min_x, min_y, max_x, max_y, created_at) VALUES ('s1', ?, 'pen', '#000000', 2, x'0001', 600, 40, 900, 120, ?)",
      [pageId, T],
    );
    const strokesBefore = await db.getAllAsync('SELECT * FROM strokes');
    await pageEmbedsRepo.create(db, { notebookId: nb, pageId, kind: 'lab_entry', targetId: 'rlc-circuit', ...box(600, 40) }, T);
    const placed = (await pageEmbedsRepo.forNotebook(db, nb))[0]!;
    await pageEmbedsRepo.move(db, placed.id, { x: 40, y: 400 });
    await pageEmbedsRepo.remove(db, placed.id);
    expect(strokesBefore).toHaveLength(1);
    await expect(pageEmbedsRepo.create(db, { notebookId: nb, pageId, kind: 'lesson', targetId: 'nope', ...box(0, 0) })).rejects.toThrow(/no longer exists/);
    await expect(pageEmbedsRepo.create(db, { notebookId: nb, pageId, kind: 'lab_entry', targetId: 'warp-drive', ...box(0, 0) })).rejects.toThrow(/no longer exists/);
    await expect(pageEmbedsRepo.create(db, { notebookId: nb, pageId: 'other', kind: 'lab_entry', targetId: 'rlc-circuit', ...box(0, 0) })).rejects.toThrow(/page/);
    await expect(pageEmbedsRepo.create(db, { notebookId: nb, pageId, kind: 'lab_entry', targetId: 'rlc-circuit', x: 0, y: 0, width: 0, height: 10 })).rejects.toThrow(/place/);
    expect(await db.getAllAsync('SELECT * FROM strokes')).toEqual(strokesBefore);
  });

  it('keeps cards inside the page when created or moved', async () => {
    const { db, nb, pageId } = await setup();
    const id = await pageEmbedsRepo.create(db, { notebookId: nb, pageId, kind: 'lab_entry', targetId: 'rlc-circuit', ...box(900, -50) }, T);
    expect(await pageEmbedsRepo.get(db, id)).toMatchObject({ x: W - EMBED_WIDTH, y: 0 });
    await pageEmbedsRepo.move(db, id, { x: 100, y: 5000 });
    expect(await pageEmbedsRepo.get(db, id)).toMatchObject({ x: 100, y: H - EMBED_HEIGHT });
    await pageEmbedsRepo.remove(db, id);
    await expect(pageEmbedsRepo.move(db, id, { x: 0, y: 0 })).rejects.toThrow(/no longer on the page/);
  });

  it('goes away with its page, its notebook or what it points at', async () => {
    const { db, nb, pageId } = await setup();
    await targets(db);
    const second = await notebooksRepo.addPage(db, nb, 'lined');
    const on = (kind: 'formula' | 'flashcard_deck' | 'lab_experiment' | 'lab_entry', targetId: string, page = pageId) =>
      pageEmbedsRepo.create(db, { notebookId: nb, pageId: page, kind, targetId, ...box(40, 40) }, T);
    await on('formula', 'f1');
    await on('flashcard_deck', 'd1');
    await on('lab_experiment', 'x1');
    await on('lab_entry', 'rlc-circuit', second);
    await db.runAsync("DELETE FROM formulas WHERE id = 'f1'");
    await db.runAsync("DELETE FROM flashcard_decks WHERE id = 'd1'");
    await db.runAsync("DELETE FROM lab_experiments WHERE id = 'x1'");
    expect((await pageEmbedsRepo.forNotebook(db, nb)).map((e) => e.kind)).toEqual(['lab_entry']);
    await notebooksRepo.deletePage(db, second);
    expect(await pageEmbedsRepo.forNotebook(db, nb)).toEqual([]);
    await on('lab_entry', 'rlc-circuit');
    await db.runAsync('DELETE FROM notebooks WHERE id = ?', [nb]);
    expect(await db.getAllAsync('SELECT * FROM page_embeds')).toEqual([]);
  });
});

describe('embed layout', () => {
  it('fills the right margin, then the left, without overlapping', () => {
    const first = placeEmbed([], W, H);
    expect(first).toEqual(box(W - EMBED_WIDTH - EMBED_MARGIN, EMBED_MARGIN));
    const second = placeEmbed([first], W, H);
    expect(second.x).toBe(first.x);
    expect(second.y).toBeGreaterThanOrEqual(first.y + EMBED_HEIGHT);
    const column: ReturnType<typeof placeEmbed>[] = [];
    for (let i = 0; i < 40; i++) column.push(placeEmbed(column, W, H));
    expect(column.some((b) => b.x === EMBED_MARGIN)).toBe(true);
    // Every placed card is on the page.
    expect(column.every((b) => b.x >= 0 && b.y >= 0 && b.x + b.width <= W && b.y + b.height <= H)).toBe(true);
  });

  it('nudges up, down and across, clamped to the page', () => {
    const b = box(W - EMBED_WIDTH - EMBED_MARGIN, EMBED_MARGIN);
    expect(nudgeEmbed(b, 'up', W, H).y).toBe(0);
    expect(nudgeEmbed(b, 'down', W, H).y).toBeGreaterThan(b.y);
    expect(nudgeEmbed(b, 'side', W, H).x).toBe(EMBED_MARGIN);
    expect(nudgeEmbed(nudgeEmbed(b, 'side', W, H), 'side', W, H).x).toBe(b.x);
    expect(nudgeEmbed(box(0, H - EMBED_HEIGHT), 'down', W, H).y).toBe(H - EMBED_HEIGHT);
  });

  it('turns cards into prefixed hotspots on the right pages', () => {
    const cards = [
      { id: 'a', pageId: 'p1', ...box(10, 20) },
      { id: 'b', pageId: 'p2', ...box(30, 40) },
      { id: 'c', pageId: 'gone', ...box(0, 0) },
    ];
    const { hotspots, byPage } = embedHotspots(cards, new Map([['p1', 0], ['p2', 3]]));
    expect(hotspots).toEqual([
      { id: `${EMBED_HOTSPOT_PREFIX}a`, pageIndex: 0, ...box(10, 20) },
      { id: `${EMBED_HOTSPOT_PREFIX}b`, pageIndex: 3, ...box(30, 40) },
    ]);
    expect(byPage.get(3)!.map((c) => c.id)).toEqual(['b']);
  });
});

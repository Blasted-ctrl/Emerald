/**
 * @jest-environment node
 */
import { aiUsageRepo } from '@/database/repositories/aiUsage';
import { titleFrom, tutorRepo } from '@/database/repositories/tutor';

import { createTestDb } from '../helpers/nodeDb';

describe('tutor repository', () => {
  it('stores conversations, messages and context without image data', async () => {
    const db = await createTestDb();
    const id = await tutorRepo.create(db, {
      courseId: null,
      mode: 'quiz',
      context: [
        { kind: 'document', documentId: 'doc1', title: 'Lecture 1', pages: [0, 2] },
        { kind: 'image', label: 'Photo', dataUrl: 'data:image/jpeg;base64,AAAA' },
      ],
    });
    const conv = await tutorRepo.get(db, id);
    expect(conv?.mode).toBe('quiz');
    expect(conv?.context).toEqual([{ kind: 'document', documentId: 'doc1', title: 'Lecture 1', pages: [0, 2] }]);

    const u = await tutorRepo.addMessage(db, { conversationId: id, role: 'user', content: 'Q', attachments: { lines: ['Lecture 1: pages 1, 3'] } }, 1000);
    const a = await tutorRepo.addMessage(db, { conversationId: id, role: 'assistant', content: '', status: 'streaming' }, 1001);
    await tutorRepo.finishMessage(db, a, { content: 'Answer $x^2$', status: 'complete', model: 'm', tokensIn: 10, tokensOut: 20 });
    const msgs = await tutorRepo.messages(db, id);
    expect(msgs.map((m) => [m.id, m.role, m.status])).toEqual([
      [u, 'user', 'complete'],
      [a, 'assistant', 'complete'],
    ]);
    expect(msgs[0]!.attachments?.lines).toEqual(['Lecture 1: pages 1, 3']);
    expect(msgs[1]!.tokensOut).toBe(20);
    expect((await tutorRepo.list(db))[0]!.messageCount).toBe(2);

    await tutorRepo.remove(db, id);
    expect(await tutorRepo.messages(db, id)).toEqual([]);
  });

  it('marks answers interrupted by an app restart as stopped', async () => {
    const db = await createTestDb();
    const id = await tutorRepo.create(db, { courseId: null, mode: 'explain' });
    const a = await tutorRepo.addMessage(db, { conversationId: id, role: 'assistant', content: 'partial', status: 'streaming' });
    await tutorRepo.recoverInterrupted(db);
    expect((await tutorRepo.messages(db, id)).find((m) => m.id === a)?.status).toBe('stopped');
  });

  it('saves study guides', async () => {
    const db = await createTestDb();
    const g = await tutorRepo.saveGuide(db, { courseId: null, title: ' Laplace ', content: '# Guide', sources: ['Lecture 4'] });
    expect(await tutorRepo.getGuide(db, g)).toMatchObject({ title: 'Laplace', sources: ['Lecture 4'] });
    await tutorRepo.removeGuide(db, g);
    expect(await tutorRepo.listGuides(db)).toEqual([]);
  });

  it('makes short titles from the first question', () => {
    expect(titleFrom('  What is a **Laplace** transform?  ')).toBe('What is a Laplace transform?');
    expect(titleFrom('x'.repeat(100)).length).toBeLessThanOrEqual(61);
    expect(titleFrom('')).toBe('New conversation');
  });
});

describe('AI usage', () => {
  it('totals tokens by feature since a time', async () => {
    const db = await createTestDb();
    await aiUsageRepo.record(db, 'tutor', 'm', { inputTokens: 100, outputTokens: 50 }, 1000);
    await aiUsageRepo.record(db, 'tutor', 'm', { inputTokens: null, outputTokens: 5 }, 2000);
    await aiUsageRepo.record(db, 'cards', 'm', { inputTokens: 10, outputTokens: 10 }, 3000);
    const all = await aiUsageRepo.totals(db);
    expect(all).toMatchObject({ requests: 3, inputTokens: 110, outputTokens: 65 });
    expect(all.byFeature.tutor).toEqual({ requests: 2, inputTokens: 100, outputTokens: 55 });
    expect((await aiUsageRepo.totals(db, 2500)).requests).toBe(1);
  });
});

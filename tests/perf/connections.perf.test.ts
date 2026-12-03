/**
 * @jest-environment node
 *
 * Performance budget for the Connections view on a large library. Finding
 * related work uses LIKE scans (no full-text index), so this checks that a
 * busy student's library still opens the view quickly. Measured in Node with
 * the same SQL the app runs; a tablet is a few times slower, so the budget
 * leaves room. Run with: npx jest tests/perf
 */
import { loadConnections, loadContext } from '@/features/connections/load';

import { createTestDb } from '../helpers/nodeDb';

const T = new Date(2026, 11, 3, 12).getTime();

const WORDS =
  'the of a signal frequency energy system model value change rate field charge current voltage wave proof limit sum integral matrix vector force mass'.split(
    ' ',
  );

/** Deterministic filler text of about `n` characters. */
function prose(seed: number, n: number): string {
  let s = '';
  let i = seed;
  while (s.length < n) {
    i = (i * 1103515245 + 12345) % 2147483648;
    s += `${WORDS[i % WORDS.length]} `;
  }
  return s;
}

async function bigLibrary() {
  const db = await createTestDb();
  const raw = db.raw;
  raw.exec('BEGIN');
  const concept = raw.prepare(
    'INSERT INTO concepts (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)',
  );
  for (let i = 0; i < 300; i++) concept.run(`k${i}`, `Concept number ${i}`, T, T);
  concept.run('res', 'Resonance', T, T);
  concept.run('imp', 'Impedance', T, T);
  const edge = raw.prepare(
    `INSERT INTO concept_edges (id, from_id, to_id, type, explanation, confidence, status, created_at, updated_at)
     VALUES (?, ?, ?, 'application_of', 'Linked in lectures', 0.8, 'accepted', ?, ?)`,
  );
  for (let i = 0; i < 300; i++) edge.run(`e${i}`, `k${i % 300}`, `k${(i * 7 + 1) % 300}`, T, T);
  edge.run('e-ri', 'res', 'imp', T, T);

  // 150 indexed sources of 20 chunks each: about 2.7 MB of text.
  const source = raw.prepare(
    `INSERT INTO sources (id, kind, ref_id, title, origin, content_hash, indexed_at, changed_at)
     VALUES (?, 'document', ?, ?, 'import', 'h', ?, ?)`,
  );
  const chunk = raw.prepare(
    `INSERT INTO source_chunks (id, seq, source_id, ordinal, page_index, text, char_start, char_end, tokens, origin, hash)
     VALUES (?, ?, ?, ?, 0, ?, 0, 900, 200, 'import', 'h')`,
  );
  let seq = 0;
  for (let s = 0; s < 150; s++) {
    source.run(`s${s}`, `d${s}`, `Lecture ${s}`, T, T);
    for (let c = 0; c < 20; c++) {
      const extra = s % 25 === 0 && c === 3 ? ' resonance appears here ' : '';
      chunk.run(`c${s}-${c}`, seq++, `s${s}`, c, prose(s * 100 + c, 900) + extra);
    }
  }

  // 60 conversations of 30 messages, 40 practice exams of 20 questions.
  const conv = raw.prepare(
    "INSERT INTO ai_conversations (id, title, mode, created_at, updated_at) VALUES (?, ?, 'explain', ?, ?)",
  );
  const msg = raw.prepare(
    'INSERT INTO ai_messages (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  for (let a = 0; a < 60; a++) {
    conv.run(`a${a}`, `Chat ${a}`, T, T + a);
    for (let m = 0; m < 30; m++)
      msg.run(`a${a}-${m}`, `a${a}`, m % 2 ? 'assistant' : 'user', prose(a * 50 + m, 600), T + m);
  }
  msg.run('focus', 'a0', 'user', 'Why does Resonance depend on Impedance?', T + 99);
  const exam = raw.prepare(
    'INSERT INTO practice_exams (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)',
  );
  const q = raw.prepare(
    "INSERT INTO questions (id, exam_id, position, type, prompt) VALUES (?, ?, ?, 'short_answer', ?)",
  );
  for (let p = 0; p < 40; p++) {
    exam.run(`p${p}`, `Quiz ${p}`, T, T);
    for (let i = 0; i < 20; i++) q.run(`p${p}-${i}`, `p${p}`, i, prose(p * 30 + i, 200));
  }
  raw.exec('COMMIT');
  return db;
}

describe('connections performance (large library)', () => {
  it('opens the Connections view for a conversation within budget', async () => {
    const db = await bigLibrary();
    let best = Infinity;
    let found = 0;
    for (let r = 0; r < 3; r++) {
      const t = performance.now();
      const ctx = await loadContext(db, { kind: 'tutor', id: 'a0' });
      const result = await loadConnections(db, ctx!);
      best = Math.min(best, performance.now() - t);
      found = result.length;
    }
    console.log(`connections on a 2.7 MB library: ${best.toFixed(1)} ms`);
    expect(found).toBeGreaterThanOrEqual(2);
    expect(best).toBeLessThan(150);
  });
});

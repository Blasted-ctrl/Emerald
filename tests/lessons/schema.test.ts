/**
 * @jest-environment node
 */
import { lessonFromAi, LESSON_JSON_SCHEMA, toLessonBlocks, type AiBlock } from '@/features/lessons/generatePrompt';
import {
  BLOCK_TYPES,
  emptyBlock,
  insertBlock,
  LESSON_SCHEMA_VERSION,
  LIMITS,
  moveBlock,
  newBlockId,
  parseLessonContent,
  removeBlock,
  validateLesson,
  type LessonBlock,
} from '@/features/lessons/schema';
import { STARTER_LESSON } from '@/features/lessons/starter';

const lesson = (blocks: unknown[]) => ({ version: LESSON_SCHEMA_VERSION, blocks });
const errorsOf = (raw: unknown) => {
  const r = validateLesson(raw);
  return r.ok ? [] : r.errors;
};

const choice = { id: 'c', type: 'check', question: 'Q?', format: 'choice', options: ['a', 'b', 'c'], correctIndex: 1, explanation: '', hint: '' };

describe('lesson schema', () => {
  it('accepts the starter lesson, which uses every block type', () => {
    const r = validateLesson(STARTER_LESSON.content);
    expect(r.ok).toBe(true);
    const types = new Set(STARTER_LESSON.content.blocks.map((b) => b.type));
    expect([...BLOCK_TYPES].every((t) => types.has(t))).toBe(true);
  });

  it('round-trips through JSON unchanged', () => {
    const r = parseLessonContent(JSON.stringify(STARTER_LESSON.content));
    expect(r.ok && r.value).toEqual(validateLesson(STARTER_LESSON.content).ok && (validateLesson(STARTER_LESSON.content) as { value: unknown }).value);
  });

  it('rejects other versions, with a clear message for newer ones', () => {
    expect(errorsOf({ version: 2, blocks: [] })[0]).toMatch(/newer than this build/);
    expect(errorsOf({ version: 0, blocks: [] })[0]).toMatch(/Unknown lesson schema version/);
    expect(errorsOf({ blocks: [] })[0]).toMatch(/version/);
    expect(parseLessonContent('{not json').ok).toBe(false);
  });

  it('needs between 1 and the maximum number of blocks', () => {
    expect(errorsOf(lesson([]))[0]).toMatch(/at least one/);
    const many = Array.from({ length: LIMITS.blocks + 1 }, (_, i) => ({ id: `r${i}`, type: 'reflection', prompt: 'Why?' }));
    expect(errorsOf(lesson(many))[0]).toMatch(/at most/);
  });

  it('rejects unknown block types, bad ids and duplicate ids', () => {
    expect(errorsOf(lesson([{ id: 'a', type: 'video', url: 'x' }]))[0]).toMatch(/unknown block type/);
    expect(errorsOf(lesson([{ id: 'has space', type: 'reflection', prompt: 'x' }]))[0]).toMatch(/id must be/);
    expect(errorsOf(lesson([{ id: 'a', type: 'reflection', prompt: 'x' }, { id: 'a', type: 'reflection', prompt: 'y' }]))[0]).toMatch(/used twice/);
  });

  it('checks the fields of each type', () => {
    expect(errorsOf(lesson([{ id: 'e', type: 'explanation', title: 'T', body: '  ' }]))[0]).toMatch(/body is empty/);
    expect(errorsOf(lesson([{ id: 'w', type: 'worked_example', problem: 'P', steps: [] }]))[0]).toMatch(/steps needs at least 1/);
    expect(errorsOf(lesson([{ id: 'w', type: 'worked_example', problem: 'P', steps: ['ok', 3] }]))[0]).toMatch(/only hold text/);
    expect(errorsOf(lesson([{ id: 'p', type: 'prediction', prompt: 'P', options: ['only one'], reveal: 'R' }])).join()).toMatch(/no options or at least 2/);
    expect(errorsOf(lesson([{ id: 'r', type: 'recall', prompt: 'P' }]))[0]).toMatch(/answer is missing/);
    expect(errorsOf(lesson([{ id: 'x', type: 'explanation', body: 42 }]))[0]).toMatch(/must be text/);
  });

  it('marks check questions strictly by format', () => {
    expect(validateLesson(lesson([choice])).ok).toBe(true);
    expect(errorsOf(lesson([{ ...choice, correctIndex: 3 }]))[0]).toMatch(/does not point at one of the options/);
    expect(errorsOf(lesson([{ ...choice, correctIndex: 1.5 }]))[0]).toMatch(/does not point/);
    expect(errorsOf(lesson([{ ...choice, correctIndex: undefined }]))[0]).toMatch(/correctIndex is missing/);
    expect(errorsOf(lesson([{ ...choice, options: ['a'] }])).join()).toMatch(/at least 2/);
    expect(errorsOf(lesson([{ ...choice, format: 'essay' }]))[0]).toMatch(/format must be/);
    expect(errorsOf(lesson([{ id: 'n', type: 'check', question: 'Q', format: 'numeric' }]))[0]).toMatch(/answer is missing/);
    expect(errorsOf(lesson([{ id: 'n', type: 'check', question: 'Q', format: 'numeric', answer: 2, tolerance: -1 }]))[0]).toMatch(/negative/);
    expect(errorsOf(lesson([{ id: 'n', type: 'check', question: 'Q', format: 'numeric', answer: Number.NaN }]))[0]).toMatch(/must be a number/);
    expect(errorsOf(lesson([{ id: 't', type: 'check', question: 'Q', format: 'text', accepted: [] }]))[0]).toMatch(/accepted needs at least 1/);
  });

  it('only allows Lab simulations that exist', () => {
    expect(validateLesson(lesson([{ id: 'l', type: 'lab', entryId: 'rlc-circuit', prompt: '' }])).ok).toBe(true);
    expect(errorsOf(lesson([{ id: 'l', type: 'lab', entryId: 'warp-drive', prompt: '' }]))[0]).toMatch(/not a Lab experiment/);
    expect(validateLesson(lesson([{ id: 'l', type: 'lab', entryId: 'warp-drive' }]), { labIds: new Set(['warp-drive']) }).ok).toBe(true);
  });

  it('drops unknown properties and fills format defaults, so stored lessons have one shape', () => {
    const r = validateLesson(lesson([{ ...choice, injected: '<script>', unit: 'm', accepted: ['x'] }]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const b = r.value.blocks[0]!;
    expect(b).not.toHaveProperty('injected');
    expect(b).toMatchObject({ format: 'choice', unit: '', accepted: [], answer: null });
  });

  it('edits blocks without mutating the original', () => {
    const blocks: LessonBlock[] = [emptyBlock('explanation', 'a'), emptyBlock('check', 'b'), emptyBlock('recall', 'c')];
    expect(moveBlock(blocks, 0, 2).map((b) => b.id)).toEqual(['b', 'c', 'a']);
    expect(moveBlock(blocks, 2, 0).map((b) => b.id)).toEqual(['c', 'a', 'b']);
    expect(moveBlock(blocks, 0, 5).map((b) => b.id)).toEqual(['a', 'b', 'c']);
    expect(insertBlock(blocks, 1, emptyBlock('lab', 'd')).map((b) => b.id)).toEqual(['a', 'd', 'b', 'c']);
    expect(removeBlock(blocks, 'b').map((b) => b.id)).toEqual(['a', 'c']);
    expect(blocks.map((b) => b.id)).toEqual(['a', 'b', 'c']);
    const id = newBlockId(['a', 'b']);
    expect(id).toMatch(/^[A-Za-z0-9_-]{1,40}$/);
    expect(newBlockId([id])).not.toBe(id);
  });

  it('treats empty new blocks as incomplete until filled in', () => {
    expect(validateLesson(lesson([emptyBlock('explanation', 'a')])).ok).toBe(false);
    expect(validateLesson(lesson([emptyBlock('reflection', 'a')])).ok).toBe(true);
  });
});

describe('AI lessons', () => {
  const blank: AiBlock = {
    type: 'explanation',
    title: '',
    body: '',
    problem: '',
    steps: [],
    answer: '',
    prompt: '',
    options: [],
    correctIndex: null,
    reveal: '',
    question: '',
    format: null,
    numericAnswer: null,
    tolerance: null,
    unit: '',
    accepted: [],
    explanation: '',
    hint: '',
    recallAnswer: '',
    labEntryId: null,
  };
  const good: AiBlock[] = [
    { ...blank, type: 'prediction', prompt: 'Guess', options: ['up', 'down'], correctIndex: 0, reveal: 'Up.' },
    { ...blank, type: 'explanation', title: 'Why', body: '$x^2$ grows.' },
    { ...blank, type: 'worked_example', problem: 'Solve', steps: ['one', 'two'], answer: '4' },
    { ...blank, type: 'check', question: '2+2?', format: 'numeric', numericAnswer: 4, tolerance: 0, unit: '' },
    { ...blank, type: 'check', question: 'Name it', format: 'text', accepted: ['Ohm'] },
    { ...blank, type: 'lab', labEntryId: 'rlc-circuit', prompt: 'Try R' },
    { ...blank, type: 'recall', prompt: 'Recall', recallAnswer: 'It' },
    { ...blank, type: 'reflection', prompt: 'Reflect' },
  ];

  it('asks for a strict schema with every field required', () => {
    const item = LESSON_JSON_SCHEMA.schema.properties.blocks.items;
    expect(item.additionalProperties).toBe(false);
    expect([...item.required].sort()).toEqual(Object.keys(item.properties).sort());
    expect(item.properties.labEntryId.enum).toContain('rlc-circuit');
  });

  it('converts and validates a well-formed result', () => {
    const r = lessonFromAi({ title: ' Squares ', summary: 'S', blocks: good });
    expect(r.title).toBe('Squares');
    expect(r.content.blocks.map((b) => b.type)).toEqual(good.map((b) => b.type));
    expect(r.content.blocks[3]).toMatchObject({ format: 'numeric', answer: 4 });
    expect(new Set(r.content.blocks.map((b) => b.id)).size).toBe(good.length);
  });

  it('rejects the whole lesson when any block is invalid', () => {
    expect(() => lessonFromAi({ title: 'T', summary: '', blocks: [...good, { ...blank, type: 'check', question: 'Q', format: 'choice', options: ['a', 'b'], correctIndex: 7 }] })).toThrow(/did not pass validation/);
    expect(() => lessonFromAi({ title: 'T', summary: '', blocks: [{ ...blank, type: 'lab', labEntryId: 'made-up', prompt: 'x' }] })).toThrow(/not a Lab experiment/);
    expect(() => lessonFromAi({ title: 'T', summary: '', blocks: [{ ...blank, type: 'quiz' }] })).toThrow(/unknown block type/);
    expect(() => lessonFromAi({ title: '', summary: '', blocks: good })).toThrow(/no title/);
    expect(() => lessonFromAi({ title: 'T', summary: '', blocks: [] })).toThrow(/no blocks/);
    expect(() => lessonFromAi(null)).toThrow(/no lesson/);
  });

  it('ignores options on a prediction without them and nulls its answer', () => {
    const blocks = toLessonBlocks([{ ...blank, type: 'prediction', prompt: 'P', reveal: 'R', correctIndex: 2 }]);
    expect(blocks[0]).toMatchObject({ options: [], correctIndex: null });
  });
});

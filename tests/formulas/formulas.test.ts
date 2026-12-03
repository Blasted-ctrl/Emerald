/**
 * @jest-environment node
 */
import { formulasRepo, validateFormula, type FormulaInput } from '@/database/repositories/formulas';
import { searchAll } from '@/database/repositories/search';
import { installStarterFormulas } from '@/features/formulas/install';
import { STARTER_FORMULAS } from '@/features/formulas/starter';

import { createTestDb } from '../helpers/nodeDb';

const base: FormulaInput = {
  kind: 'formula',
  name: 'Ohm',
  expression: 'V = IR',
  purpose: '',
  variables: [{ symbol: ' V ', meaning: 'voltage', unit: 'V' }, { symbol: '', meaning: '', unit: '' }],
  assumptions: '',
  derivation: '',
  example: '',
  mistakes: '',
  sources: ['  Course notes week 2 ', ''],
  domain: 'Circuits',
  courseId: null,
  conceptId: null,
};

describe('formula library', () => {
  it('validates the essentials', () => {
    expect(validateFormula({ ...base, name: ' ' })).toMatch(/name/);
    expect(validateFormula({ ...base, expression: '', purpose: '' })).toMatch(/formula or a statement/);
    expect(validateFormula({ ...base, expression: '', purpose: 'Energy is conserved.' })).toBeNull();
  });

  it('stores cleaned fields and searches name, expression, purpose and variables', async () => {
    const db = await createTestDb();
    const id = await formulasRepo.create(db, base);
    const f = (await formulasRepo.get(db, id))!;
    expect(f.variables).toEqual([{ symbol: 'V', meaning: 'voltage', unit: 'V' }]);
    expect(f.sources).toEqual(['Course notes week 2']);
    await formulasRepo.create(db, { ...base, name: 'Kinetic energy', expression: 'K = \tfrac12 mv^2', domain: 'Mechanics', variables: [{ symbol: 'm', meaning: 'mass', unit: 'kg' }] });
    expect((await formulasRepo.list(db, { query: 'ohm' })).map((x) => x.name)).toEqual(['Ohm']);
    expect((await formulasRepo.list(db, { query: 'mass' })).map((x) => x.name)).toEqual(['Kinetic energy']);
    expect((await formulasRepo.list(db, { query: '50%_' }))).toEqual([]);
  });

  it('keeps related formulas symmetric and cleans up on delete', async () => {
    const db = await createTestDb();
    const a = await formulasRepo.create(db, { ...base, name: 'A' });
    const b = await formulasRepo.create(db, { ...base, name: 'B' });
    const c = await formulasRepo.create(db, { ...base, name: 'C' });
    await formulasRepo.setRelated(db, a, [b, c, a, 'missing']);
    expect((await formulasRepo.get(db, a))!.related.sort()).toEqual([b, c].sort());
    expect((await formulasRepo.get(db, b))!.related).toEqual([a]);
    await formulasRepo.setRelated(db, a, [c]);
    expect((await formulasRepo.get(db, b))!.related).toEqual([]);
    await formulasRepo.remove(db, c);
    expect((await formulasRepo.get(db, a))!.related).toEqual([]);
  });

  it('orders favourites first', async () => {
    const db = await createTestDb();
    await formulasRepo.create(db, { ...base, name: 'Alpha' });
    const z = await formulasRepo.create(db, { ...base, name: 'Zeta' });
    await formulasRepo.setFavourite(db, z, true);
    expect((await formulasRepo.list(db)).map((x) => x.name)).toEqual(['Zeta', 'Alpha']);
    expect((await formulasRepo.list(db, { favourites: true })).map((x) => x.name)).toEqual(['Zeta']);
  });
});

describe('starter set', () => {
  it('is complete and internally linked', () => {
    const keys = new Set(STARTER_FORMULAS.map((s) => s.key));
    expect(keys.size).toBe(STARTER_FORMULAS.length);
    for (const s of STARTER_FORMULAS) {
      expect(validateFormula(s)).toBeNull();
      expect(s.purpose && s.assumptions && s.example && s.mistakes).toBeTruthy();
      for (const r of s.related) expect(keys.has(r)).toBe(true);
    }
  });

  it('installs once, links entries and restores only what is missing', async () => {
    const db = await createTestDb();
    expect(await installStarterFormulas(db)).toBe(STARTER_FORMULAS.length);
    expect(await installStarterFormulas(db)).toBe(0);
    const all = await formulasRepo.list(db);
    const chain = all.find((f) => f.name === 'Chain rule')!;
    const deriv = all.find((f) => f.name === 'Derivative')!;
    expect(chain.related).toContain(deriv.id);
    expect(deriv.related).toContain(chain.id);
    expect(chain.origin).toBe('starter');

    await formulasRepo.remove(db, chain.id);
    expect(await installStarterFormulas(db)).toBe(1);
    const again = (await formulasRepo.list(db)).find((f) => f.name === 'Chain rule')!;
    expect(again.related).toContain(deriv.id);
    expect((await formulasRepo.get(db, deriv.id))!.related).toContain(again.id);
  });
});

describe('global search', () => {
  it('finds formulas by name and purpose', async () => {
    const db = await createTestDb();
    await installStarterFormulas(db);
    const hits = await searchAll(db, 'tangent');
    expect(hits.filter((h) => h.kind === 'formula').map((h) => h.title)).toEqual(['Derivative']);
  });
});

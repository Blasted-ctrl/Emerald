/**
 * @jest-environment node
 */
import { CONCEPT_LINK_KINDS, studioInstructions, studioRequest } from '@/features/studio/prompts';
import { STUDIO_KINDS } from '@/features/studio/kinds';
import { DEFAULT_SETTINGS } from '@/features/studio/settings';
import { UNTRUSTED_MATERIAL_RULE } from '@/features/tutor/prompts';

jest.mock('@/services/ai/material', () => ({ CITATION_RULES: 'CITE-RULES' }));

const base = { settings: DEFAULT_SETTINGS, courseName: null, concepts: [{ id: 'c1', name: 'Eigenvalues' }] };

describe('Studio instructions', () => {
  it.each([...STUDIO_KINDS])('%s always treats material as untrusted', (kind) => {
    const text = studioInstructions({ ...base, kind, hasMaterial: true });
    expect(text).toContain(UNTRUSTED_MATERIAL_RULE);
    expect(text).toContain('Never include HTML or scripts');
  });

  it('asks for citations only when material is attached', () => {
    const withMaterial = studioInstructions({ ...base, kind: 'guide', hasMaterial: true });
    const without = studioInstructions({ ...base, kind: 'guide', hasMaterial: false });
    expect(withMaterial).toContain('CITE-RULES');
    expect(without).not.toContain('CITE-RULES');
    expect(without).toMatch(/No study material is attached/);
  });

  it('sends the concept list only to kinds that link concepts', () => {
    for (const kind of STUDIO_KINDS) {
      const text = studioInstructions({ ...base, kind, hasMaterial: false });
      expect(text.includes('c1: Eigenvalues')).toBe(CONCEPT_LINK_KINDS.includes(kind));
    }
    expect(studioInstructions({ ...base, concepts: [], kind: 'dna', hasMaterial: false })).toContain('Set every "conceptId" to null.');
  });

  it('includes settings, the audio format and the course', () => {
    const text = studioInstructions({ ...base, kind: 'audio', hasMaterial: false, courseName: 'Signals', settings: { ...DEFAULT_SETTINGS, audioStyle: 'discussion', priorKnowledge: 'complex numbers' } });
    expect(text).toMatch(/Audio format: /);
    expect(text).toContain('complex numbers');
    expect(text).toContain('"Signals"');
    expect(studioInstructions({ ...base, kind: 'guide', hasMaterial: false })).not.toMatch(/Audio format/);
  });

  it('phrases the request for material or a topic', () => {
    expect(studioRequest('guide', ' Fourier ', true)).toBe('Make a study guide from the attached material, focused on: Fourier');
    expect(studioRequest('guide', '', true)).toBe('Make a study guide from the attached material.');
    expect(studioRequest('faq', 'Sampling', false)).toBe('Make an FAQ about: Sampling');
    expect(studioRequest('audio', 'Sampling', false)).toBe('Make an audio lesson script about: Sampling');
  });
});

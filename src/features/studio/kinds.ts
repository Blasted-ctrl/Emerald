/**
 * What the Studio can make. Stored as plain text in studio_artifacts.kind;
 * never rename an id once shipped (unknown ids are skipped when reading).
 */
export const STUDIO_KINDS = [
  'guide',
  'formula_sheet',
  'glossary',
  'faq',
  'mind_map',
  'comparison',
  'audio',
  'translator',
  'project',
  'reverse',
  'what_if',
  'dna',
] as const;

export type StudioKind = (typeof STUDIO_KINDS)[number];

export type StudioGroup = 'read' | 'listen' | 'explore';

export const STUDIO_GROUPS: { id: StudioGroup; label: string; hint: string }[] = [
  { id: 'read', label: 'Revise', hint: 'Guides and reference sheets from your material' },
  { id: 'listen', label: 'Listen', hint: 'Scripted lessons read aloud by the device' },
  { id: 'explore', label: 'Explore', hint: 'Representations, projects and investigations' },
];

export type KindInfo = {
  kind: StudioKind;
  group: StudioGroup;
  label: string;
  /** One line under the label in the picker. */
  hint: string;
  /** Placeholder for the topic field. */
  placeholder: string;
};

export const KINDS: readonly KindInfo[] = [
  { kind: 'guide', group: 'read', label: 'Study guide', hint: 'Overview, key ideas, worked examples and a self-test', placeholder: 'What should the guide cover?' },
  { kind: 'formula_sheet', group: 'read', label: 'Formula sheet', hint: 'Formulas with every symbol named and when each applies', placeholder: 'Which formulas, e.g. RLC transients' },
  { kind: 'glossary', group: 'read', label: 'Glossary', hint: 'Terms, precise definitions and short examples', placeholder: 'Which terms or chapter?' },
  { kind: 'faq', group: 'read', label: 'FAQ', hint: 'The questions students actually get stuck on', placeholder: 'Which topic?' },
  { kind: 'mind_map', group: 'read', label: 'Mind map', hint: 'How the ideas of a topic hang together', placeholder: 'Which topic should the map show?' },
  { kind: 'comparison', group: 'read', label: 'Comparison', hint: 'Two to five ideas side by side', placeholder: 'What should be compared, e.g. BFS and DFS' },
  { kind: 'audio', group: 'listen', label: 'Audio lesson', hint: 'A chaptered, cited script played with the device voice', placeholder: 'What should the lesson teach?' },
  { kind: 'translator', group: 'explore', label: 'Concept translator', hint: 'One idea in words, symbols, graphs, numbers and analogy', placeholder: 'Which concept, e.g. eigenvalues' },
  { kind: 'project', group: 'explore', label: 'Build it', hint: 'A small project with milestones, hints and checks', placeholder: 'What should you build, e.g. a PID simulation' },
  { kind: 'reverse', group: 'explore', label: 'Reverse engineering', hint: 'Start from a working system and find its principles', placeholder: 'Which system, e.g. an LRU cache' },
  { kind: 'what_if', group: 'explore', label: 'What if', hint: 'Change one assumption at a time and predict first', placeholder: 'Which model, e.g. a damped oscillator' },
  { kind: 'dna', group: 'explore', label: 'Concept DNA', hint: 'The prerequisites behind an idea, checked against your progress', placeholder: 'Which concept should be broken down?' },
];

export function kindInfo(kind: StudioKind): KindInfo {
  return KINDS.find((k) => k.kind === kind) ?? KINDS[0]!;
}

export function isStudioKind(value: unknown): value is StudioKind {
  return typeof value === 'string' && (STUDIO_KINDS as readonly string[]).includes(value);
}

export const kindsIn = (group: StudioGroup): KindInfo[] => KINDS.filter((k) => k.group === group);

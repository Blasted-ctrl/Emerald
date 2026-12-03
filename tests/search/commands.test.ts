jest.mock('lucide-react-native', () => new Proxy({}, { get: (_t, name) => (name === '__esModule' ? false : String(name)) }));
jest.mock('@/stores/settingsStore', () => ({ useSettingsStore: { getState: () => ({}) } }));

import { allCommands, matchCommands } from '@/features/search/commands';

describe('command matching', () => {
  it('lists creation actions for an empty query', () => {
    const ids = matchCommands('').map((c) => c.id);
    expect(ids[0]).toBe('new-notebook');
    expect(ids.every((id) => !id.startsWith('go-'))).toBe(true);
  });

  it('matches word prefixes in labels before keywords', () => {
    expect(matchCommands('new note')[0]!.id).toBe('new-notebook');
    expect(matchCommands('pomodoro')[0]!.id).toBe('start-focus');
    expect(matchCommands('dark')[0]!.id).toBe('toggle-theme');
  });

  it('requires every word to match', () => {
    expect(matchCommands('new zebra')).toEqual([]);
  });

  it('includes a go-to command for every destination', () => {
    expect(allCommands().some((c) => c.id === 'go-calendar' && c.href === '/calendar')).toBe(true);
    expect(matchCommands('calendar').map((c) => c.id)).toContain('go-calendar');
  });
});

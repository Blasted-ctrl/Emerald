/**
 * Smoke test for the Lab expansion renderers: every new catalogue entry is
 * drawn through ExperimentView in its normal, hidden (prediction pending) and
 * compact (comparison) modes. Skia, gestures and icons are stubbed, so this
 * checks the React tree and the engine wiring, not the pixels.
 */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { createElement } from 'react';

import { CATALOGUE } from '@/features/lab/catalogue';
import { ExperimentView } from '@/features/lab/ExperimentView';
import { HIDDEN_TEXT } from '@/features/lab/experiments/shared';

jest.mock('@/database/client', () => ({ db: () => null }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => false }), useLocalSearchParams: () => ({}) }));
jest.mock('@/stores/settingsStore', () => ({
  useSetting: () => 'dark',
  useSettingsStore: (select: (s: { settings: { sidebarCollapsed: boolean } }) => unknown) => select({ settings: { sidebarCollapsed: false } }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('react-native-reanimated', () => {
  const RN = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: { createAnimatedComponent: (c: unknown) => c, View: RN.View },
    Easing: { bezier: () => (t: number) => t },
    useReducedMotion: () => true,
    useSharedValue: (v: unknown) => ({ value: v }),
    useAnimatedStyle: () => ({}),
    withTiming: (v: unknown) => v,
  };
});
jest.mock('@/hooks/useLayout', () => ({
  useLayout: () => ({ width: 1280, height: 800, isTablet: true, isWide: true, isLandscape: true, gutter: 24, contentWidth: 1032, twoColumns: true }),
}));
jest.mock('@shopify/react-native-skia', () => {
  // A path builder whose every method chains, and build() returns a token.
  const builder = (): unknown => new Proxy({}, { get: (_t, k) => (k === 'build' ? () => ({ path: true }) : () => builder()) });
  return { Skia: { PathBuilder: { Make: builder } }, Canvas: () => null, Path: () => null, DashPathEffect: () => null };
});
jest.mock('react-native-gesture-handler', () => {
  // Gesture.X() and every chained configuration call return the same chainable stub.
  const chain = (): unknown => new Proxy(() => chain(), { get: () => () => chain() });
  return { Gesture: new Proxy({}, { get: () => () => chain() }), GestureDetector: ({ children }: { children: unknown }) => children };
});
jest.mock('lucide-react-native', () => new Proxy({ __esModule: true }, { get: (t, k) => (k in t ? t[k as never] : () => null) }));

const NEW_ENTRIES = [
  'fourier-series',
  'fourier-transform',
  'taylor',
  'convolution',
  'sampling',
  'op-amp',
  'rc-filter',
  'rlc-filter',
  'graph',
  'hash-table',
  'recursion',
  'dp',
  'pipeline',
  'cache',
  'paging',
  'heap',
];

const noop = () => {};

/** Canvases draw only once they know their size: lay everything out, twice for views that appear after the first pass. */
async function layOut() {
  for (let pass = 0; pass < 2; pass++) {
    const sized = screen.container.queryAll((n) => typeof n.props.onLayout === 'function');
    for (const n of sized) await fireEvent(n, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 700, height: 360 } } });
  }
}

describe('Lab expansion renderers', () => {
  const MODES = [
    ['normal', {}],
    ['hidden', { hidden: true }],
    ['compact', { compact: true }],
  ] as const;
  const cases = NEW_ENTRIES.flatMap((id) => MODES.map(([mode, props]) => [id, mode, props] as const));

  it.each(cases)('%s renders (%s)', async (id, _mode, props) => {
    const viz = CATALOGUE.find((e) => e.id === id)!.create();
    await render(createElement(ExperimentView, { viz, onChange: noop, ...props }));
    expect(screen.toJSON()).toBeTruthy();
    await layOut();
    expect(screen.toJSON()).toBeTruthy();
  });

  it('draws plots once laid out, and masks them while a prediction is pending', async () => {
    const viz = CATALOGUE.find((e) => e.id === 'sampling')!.create();
    await render(createElement(ExperimentView, { viz, onChange: noop }));
    const before = screen.container.queryAll(() => true).length;
    await layOut();
    // Tick labels and the plot surface appear only after layout.
    expect(screen.container.queryAll(() => true).length).toBeGreaterThan(before);
    expect(screen.queryAllByText(HIDDEN_TEXT)).toHaveLength(0);

    await render(createElement(ExperimentView, { viz, onChange: noop, hidden: true }));
    await layOut();
    expect(screen.queryAllByText(HIDDEN_TEXT).length).toBeGreaterThan(0);
  });
});

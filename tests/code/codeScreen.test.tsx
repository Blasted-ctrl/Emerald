/**
 * The Code Lab screen with a real (in-memory) database and a stand-in for
 * the hidden WebView. Code handed over from a message is shown with a
 * warning and is sent to the sandbox only when Run is pressed.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { codeSnippetsRepo } from '@/database/repositories/codeSnippets';
import { CodeScreen } from '@/features/code/CodeScreen';
import { openInCodeEditor } from '@/features/code/handoff';
import type { SandboxFrameProps } from '@/features/code/sandbox/SandboxFrame';
import type { SandboxCommand } from '@/features/code/sandbox/protocol';

import { createTestDb, type NodeSqlDatabase } from '../helpers/nodeDb';

let mockDb: NodeSqlDatabase;
const mockPush = jest.fn();
const mockSent: SandboxCommand[] = [];
let mockFrame: SandboxFrameProps | null = null;

jest.mock('@/database/client', () => ({ db: () => mockDb }));
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a) },
  useRouter: () => ({ push: mockPush, navigate: mockPush, back: jest.fn(), setParams: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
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
jest.mock('@/stores/settingsStore', () => ({
  useSetting: () => 'dark',
  useSettingsStore: (select: (s: { settings: { sidebarCollapsed: boolean } }) => unknown) =>
    select({ settings: { sidebarCollapsed: false } }),
}));
jest.mock('@/hooks/useLayout', () => ({
  useLayout: () => ({
    width: 1280,
    height: 800,
    isTablet: true,
    isWide: true,
    isLandscape: true,
    gutter: 24,
    contentWidth: 1032,
    twoColumns: true,
  }),
}));
jest.mock(
  'lucide-react-native',
  () => new Proxy({ __esModule: true }, { get: (t, k) => (k in t ? t[k as never] : () => null) }),
);
// The hidden WebView: reports ready and records every command the app sends.
jest.mock('@/features/code/sandbox/SandboxFrame', () => ({
  SandboxFrame: (props: SandboxFrameProps) => {
    mockFrame = props;
    jest.requireActual<typeof import('react')>('react').useEffect(() => {
      props.onTransport((cmd) => mockSent.push(cmd));
      props.onMessage(JSON.stringify({ type: 'ready', worker: true }));
      return () => props.onTransport(null);
    }, [props]);
    return null;
  },
}));

const realError = console.error;
beforeAll(() => {
  jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    if (typeof args[0] === 'string' && args[0].includes('act(')) return;
    realError(...args);
  });
});
afterAll(() => jest.restoreAllMocks());

beforeEach(async () => {
  mockDb = await createTestDb();
  mockSent.length = 0;
  mockFrame = null;
});

describe('Code Lab screen', () => {
  jest.setTimeout(30_000);

  it('shows imported code with a warning and runs it only when Run is pressed', async () => {
    const code = "fetch('https://example.com'); console.log('from the tutor')";
    openInCodeEditor(code, 'javascript');
    expect(mockPush).toHaveBeenCalledWith('/lab/code');

    await render(<CodeScreen />);
    await screen.findByText(/This code came from a message or note/, undefined, { timeout: 5_000 });
    await waitFor(() => expect(screen.getByText('Ready')).toBeTruthy());
    // Mounted, sandbox ready, code in the editor: nothing has been sent.
    expect(mockSent).toEqual([]);

    await fireEvent.press(screen.getByText('Run'));
    expect(mockSent).toEqual([
      {
        type: 'run',
        runId: expect.any(String),
        language: 'javascript',
        code,
        limits: expect.any(Object),
      },
    ]);

    const runId = (mockSent[0] as { runId: string }).runId;
    await act(async () => {
      mockFrame!.onMessage(
        JSON.stringify({
          type: 'output',
          runId,
          chunks: [{ stream: 'out', text: 'from the tutor' }],
        }),
      );
      mockFrame!.onMessage(
        JSON.stringify({ type: 'end', runId, status: 'ok', durationMs: 4, truncated: false }),
      );
    });
    expect(await screen.findByText('from the tutor')).toBeTruthy();
    expect(screen.getByText('Finished in 4 ms')).toBeTruthy();
  });

  it('opens a saved Python snippet without offering to run it', async () => {
    const id = await codeSnippetsRepo.create(mockDb, {
      title: 'Fib',
      language: 'python',
      code: 'print(1)',
      courseId: null,
      conceptId: null,
    });
    await render(<CodeScreen snippetId={id} />);
    await screen.findByText(/Python cannot run on this device yet/, undefined, { timeout: 5_000 });
    await fireEvent.press(screen.getByText('Run'));
    expect(mockSent).toEqual([]);
  });
});

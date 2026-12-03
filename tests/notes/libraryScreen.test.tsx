/**
 * Renders the notes library against a real (in-memory) SQLite database and
 * drives it through the rail, a folder, the item menu and the trash.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { createElement } from 'react';

import { documentsRepo } from '@/database/repositories/documents';
import { foldersRepo } from '@/database/repositories/folders';
import { notebooksRepo } from '@/database/repositories/notebooks';
import { notesLibraryRepo } from '@/database/repositories/notesLibrary';
import { tagsRepo } from '@/database/repositories/tags';
import { NotesLibraryScreen } from '@/features/notebooks/library/NotesLibraryScreen';

import { createTestDb, type NodeSqlDatabase } from '../helpers/nodeDb';

require('@shopify/flash-list/jestSetup');

let mockDb: NodeSqlDatabase;
const mockPush = jest.fn();

jest.mock('@/database/client', () => ({ db: () => mockDb }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useRouter: () => ({ push: mockPush, navigate: mockPush }),
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void) => useEffect(cb, [cb]),
  };
});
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
jest.mock('@/stores/settingsStore', () => ({
  useSetting: () => 'dark',
  useSettingsStore: (select: (s: { settings: { sidebarCollapsed: boolean } }) => unknown) => select({ settings: { sidebarCollapsed: false } }),
}));
jest.mock('@/hooks/useLayout', () => ({
  useLayout: () => ({ width: 1280, height: 800, isTablet: true, isWide: true, isLandscape: true, gutter: 24, contentWidth: 1032, twoColumns: true }),
}));
// Native and GPU pieces are covered elsewhere; here only the library logic and layout run.
jest.mock('@/services/documents', () => ({
  pdfSupported: false,
  renderPageFile: jest.fn(),
  importPdfs: jest.fn(),
  removeDocumentFiles: jest.fn(),
}));
jest.mock('@shopify/react-native-skia', () => ({ Skia: {} }));
// Icons are decoration here; every named icon resolves to an empty component.
jest.mock('lucide-react-native', () => new Proxy({ __esModule: true }, { get: (t, k) => (k in t ? t[k as never] : () => null) }));
jest.mock('@/features/ink/skia', () => ({ drawStrokes: jest.fn(), drawTexts: jest.fn() }));
jest.mock('@/features/notebooks/PaperPreview', () => ({ PagePreview: () => null }));

// Queries resolve asynchronously after each render; React's act() reminders are expected noise here.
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
  const physics = await foldersRepo.create(mockDb, { name: 'Physics', parentId: null, color: '#3B82F6' });
  await foldersRepo.create(mockDb, { name: 'Mechanics', parentId: physics, color: null });
  const lecture = await notebooksRepo.create(mockDb, { title: 'Lecture 1', courseId: null, paperTemplate: 'grid', folderId: physics });
  const slides = await documentsRepo.create(mockDb, {
    title: 'Slides week 3',
    fileName: 'week3.pdf',
    filePath: 'documents/w3.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 10,
    pageSizes: [{ width: 600, height: 800 }],
    courseId: null,
  });
  await notesLibraryRepo.setFavorite(mockDb, [{ kind: 'document', id: slides }], true);
  const tag = await tagsRepo.ensure(mockDb, 'midterm');
  await tagsRepo.addToItems(mockDb, tag, [{ kind: 'notebook', id: lecture }]);
});

describe('NotesLibraryScreen', () => {
  it('lists notebooks and PDFs together with the folder rail and tags', async () => {
    await render(createElement(NotesLibraryScreen));
    expect(await screen.findByText('Lecture 1')).toBeTruthy();
    expect(screen.getByText('Slides week 3')).toBeTruthy();
    expect(screen.getAllByText('All notes')).toHaveLength(2); // title and rail
    expect(screen.getByText(/^PDF · 1 page · /)).toBeTruthy(); // kind indicator
    expect(screen.getByText(/^1 page · Physics · /)).toBeTruthy(); // folder shown in mixed views
    expect(await screen.findByLabelText('Physics, 1')).toBeTruthy();
    expect(screen.getByLabelText('Mechanics, 0')).toBeTruthy();
    expect(screen.getByLabelText('midterm, 1')).toBeTruthy();
    expect(screen.getByLabelText('Favourites, 1')).toBeTruthy();
  });

  it('opens a folder with its breadcrumb and subfolders', async () => {
    await render(createElement(NotesLibraryScreen));
    fireEvent.press(await screen.findByLabelText('Physics, 1'));
    expect(await screen.findByLabelText('Folder Mechanics, 0 items')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Slides week 3')).toBeNull());
    expect(screen.getByText('Lecture 1')).toBeTruthy();
    expect(screen.getByLabelText('Folder path')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Folder Mechanics, 0 items'));
    expect(await screen.findByText('This folder is empty')).toBeTruthy();
  });

  it('selects with a long press, moves to the trash and restores from the trash menu', async () => {
    await render(createElement(NotesLibraryScreen));
    fireEvent(await screen.findByLabelText('Lecture 1, notebook, 1 page'), 'longPress');
    expect(await screen.findByText('1 selected')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Move to trash'));
    await waitFor(() => expect(screen.queryByText('Lecture 1')).toBeNull());
    expect(await notesLibraryRepo.counts(mockDb)).toMatchObject({ trash: 1 });

    fireEvent.press(await screen.findByLabelText('Trash, 1'));
    const row = await screen.findByLabelText('Lecture 1, notebook, 1 page');
    expect(screen.getByText('Empty trash')).toBeTruthy();
    // In the trash a tap opens the item's menu at the touch point.
    fireEvent.press(row, { nativeEvent: { pageX: 100, pageY: 100 } });
    fireEvent.press(await screen.findByLabelText('Restore'));
    expect(await screen.findByText('The trash is empty')).toBeTruthy();
    expect((await notebooksRepo.list(mockDb)).map((n) => n.title)).toEqual(['Lecture 1']);
  });

  it('shows the empty trash state', async () => {
    await render(createElement(NotesLibraryScreen));
    fireEvent.press(await screen.findByLabelText('Trash, 0'));
    expect(await screen.findByText('The trash is empty')).toBeTruthy();
  });
});

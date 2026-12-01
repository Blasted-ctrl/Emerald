# Emerald roadmap

Progress checklist for building Emerald in milestones. Each phase is verified
(typecheck, lint, tests, and a visual check where possible) before the next
one starts. A box is only ticked when the feature works end to end against
real stored data.

Legend: `[x]` done and verified · `[~]` partly done (see note) · `[ ]` not started

---

## Phase 1 — Foundation ✅

- [x] Expo SDK 58 project, TypeScript strict, Expo Router (routes in `src/app`)
- [x] Dependencies installed with `npx expo install` (SDK-matched); `expo-doctor` 20/20
- [x] Architecture: `features/` (screens + logic), `database/` (migrations, repositories), `stores/`, `services/`, `theme/`, `hooks/`, `utils/`
- [x] Design system: tokens (4pt spacing, type scale, radii, motion), semantic colour roles, components (Button, IconButton, Card, TextField, SegmentedControl, TabStrip, DateTimeField, FormSheet, Screen, dialogs, toasts)
- [x] Light, dark and system themes, persisted
- [x] Responsive navigation: collapsible tablet sidebar, phone bottom bar + "More" sheet
- [x] Global search across courses, assignments, exams, notebooks, documents, flashcards and tutor conversations
- [x] SQLite with versioned, transactional migrations; foreign keys; indexes; full normalized schema for every later phase
- [x] Course management: create, edit, archive/restore (with undo), delete (with an exact account of what is deleted vs kept)
- [x] Course fields: name, code, professor, colour, icon, semester, weekly class times, topics
- [x] Course workspace with Overview, Notes, Documents, Tasks, Practice and AI Tutor tabs (later-phase tabs say so plainly)
- [x] Assignments: create, edit, complete (with undo), delete, priorities, due dates
- [x] Exam dates per course with countdowns, weight and location
- [x] Dashboard from real data only: greeting, today's schedule, open assignments, upcoming exams, weekly study chart, daily goal, course progress, continue-studying shortcuts, flashcards due, active focus indicator, quick-create
- [x] Focus mode core (pulled forward from Phase 5 so study hours are real): Pomodoro and stopwatch, timestamp-based, survives app restart, logs sessions, completion notifications on device
- [x] Manual study-time logging
- [x] Week agenda calendar (classes, exams, deadlines, logged study)
- [x] Settings: name, theme, week start, daily/weekly goals, focus defaults, semesters, data info
- [x] EAS build profiles: development, preview APK, production APK; package `com.emerald.study`
- [x] App icon, adaptive icon, splash
- [x] Unit tests: migrations, repositories (real SQL via `node:sqlite`), focus timer, date utils (30 tests)

**Verified:** `npm run check` passes; screens exercised in the web preview at 1280×800 (tablet landscape) and 375×812 (phone), light and dark.

**Not verified yet:** running on a physical Galaxy Tab S10 or an Android emulator. No APK has been built yet (needs your Expo account, see README).

## Phase 2 — Notebooks and documents ✅

- [x] Stylus input: pressure and tool type (pen / finger / mouse / other) come from Android `MotionEvent` through react-native-gesture-handler's native layer, so no custom stylus module was needed. Palm rejection works by tool type: when finger drawing is off, finger and palm contacts never draw
- [ ] Stylus hover cursor and mapping the S Pen side button / eraser end to the eraser (not done; noted below)
- [x] Skia handwriting surface; strokes stored as editable vector points (5 bytes per point, binary) with bounding boxes
- [x] Pen (pressure-sensitive), pencil, highlighter (multiplies under ink); whole-stroke and partial erasers in three sizes; colour palettes and width presets
- [x] Undo/redo, lasso select with move, resize, recolour and delete; text boxes; straight lines, rectangles, ellipses
- [x] Pen writes while fingers scroll and pinch-zoom; optional finger drawing (two fingers scroll)
- [x] Paper templates: blank, lined, grid, dotted, engineering, Cornell, isometric
- [x] Multi-page notebooks in one continuous scroll; add, duplicate (with ink), reorder, delete pages, change paper per page; autosave on every change
- [x] PDF import from the Android file picker; originals copied and never modified; native page rendering (`modules/emerald-pdf`, Android `PdfRenderer`) with a disk cache, lazy rendering of visible pages only, and resolution that follows zoom
- [x] PDF annotations (pen, highlighter, text) stored separately in page-relative coordinates; stay anchored at any zoom, orientation or screen size
- [x] Bookmarks, page thumbnails, text search (needs Android 15+ for text extraction), resume at last page
- [x] Exports: notebooks to vector PDF; documents to annotated PDF that keeps the original pages vector and searchable
- [x] Split view: document and notebook side by side with a draggable divider (the AI tutor joins as a pane in Phase 3)
- [x] Course workspaces list their notebooks and documents; Overview's recent items open them
- [x] Settings: default paper, pen colour and width, finger drawing

**Verified:** typecheck, lint, 67 unit tests, `expo-doctor` 20/20. A debug build was compiled locally and run on an Android 16 tablet emulator (1280×800 dp). Exercised there: creating a notebook, drawing with injected stylus events, highlighter, partial eraser, lasso move, text box, page thumbnails, ink persisting across an app restart, PDF import through the system picker, native rendering and thumbnails, annotating, text search and jump to page, annotated and notebook PDF export (re-imported to confirm the ink lands in the right place), and split view. Bugs found on the emulator and fixed are in the commit history.

**Not verified yet:** a physical Galaxy Tab S10 and S Pen. Real pen pressure, palm behaviour and writing latency can only be judged on the device.

## Phase 3 — AI tutor

- [ ] `server/`: small Node backend holding the OpenAI key, auth token per device, streaming proxy, usage tracking
- [ ] Streaming chat with stop, retry, history and error states
- [ ] Markdown, LaTeX, code and table rendering
- [ ] Modes: Explain, Teach, Guide me, Quiz me, Check my work, Exam prep, Summarize
- [ ] Choose documents/pages to send; explicit "this will be sent" notice
- [ ] Page references only when the source supplies them
- [ ] Image/handwriting analysis via vision input

## Phase 4 — Active learning

- [ ] Flashcards: decks, cards with LaTeX and images, FSRS scheduling, Again/Hard/Good/Easy, history, mastery
- [ ] Practice exams: all question types, timed/untimed, simulation mode, deterministic grading, AI grading with manual override, history, retakes
- [ ] Weak-topic tracking from exam results
- [ ] AI-generated cards, exams and study guides from selected material

## Phase 5 — Productivity

- [~] Focus mode: core done in Phase 1; still to do: per-session notes, richer history, full-screen lock-task option
- [ ] Calendar: month and day views, custom and recurring events, deadline notifications
- [ ] AI-proposed study plans before exams (user confirms before anything is added)
- [ ] Analytics: daily/weekly/monthly hours, per-course time, consistency, retention, scores, strong/weak topics, goal completion
- [ ] Backup and restore (database + notebooks + PDFs + attachments as one archive), data export

## Phase 6 — QA and deployment

- [ ] Persistence, offline and lifecycle tests on device
- [ ] Portrait/landscape pass on the Tab S10
- [ ] Large-PDF and handwriting performance profiling
- [ ] API failure handling
- [ ] Backup/restore round trip
- [ ] Production APK installed on the tablet; update-in-place verified

---

## Known limitations (current)

- Physical S Pen and Tab S10 behaviour has **not** been tested yet. Phase 2 was verified on an Android 16 tablet emulator with injected stylus events; real pressure curves, latency and palm contact need a session on the device.
- No stylus hover cursor; S Pen side button / eraser end not mapped to the eraser.
- PDF search reports the page and a snippet but does not highlight the match on the page; it needs Android 15+ and a text layer.
- Annotated export skips rotated PDF pages (and says how many); exported text boxes are limited to Latin-1 characters.
- Very large notebooks (hundreds of dense pages) have not been profiled yet; Phase 6 covers it.
- The web preview is for development only. Notebooks render there, but PDFs do not (the renderer is native), some motion is skipped, and expo-sqlite on web stores data in the browser.
- Notifications are only scheduled on Android/iOS. Exact-time delivery on Android 14+ depends on the exact-alarm permission, which is not requested yet; a focus-end notification may arrive a little late.
- Course "progress" is defined as completed assignments ÷ assignments added. It is labelled as such and is not an exam-readiness estimate.
- Keyboard shortcuts are not wired up yet (planned with the notebook editor, where they matter most).

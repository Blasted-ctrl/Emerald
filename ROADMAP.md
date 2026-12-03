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
- [~] S Pen side button / eraser end act as the eraser (done in Phase 3/4 via `modules/emerald-stylus`, needs a real-pen check); stylus hover cursor not done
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
- [x] Split view: document and notebook side by side with a draggable divider (the AI tutor joined as a pane in Phase 3)
- [x] Course workspaces list their notebooks and documents; Overview's recent items open them
- [x] Settings: default paper, pen colour and width, finger drawing

**Verified:** typecheck, lint, 67 unit tests, `expo-doctor` 20/20. A debug build was compiled locally and run on an Android 16 tablet emulator (1280×800 dp). Exercised there: creating a notebook, drawing with injected stylus events, highlighter, partial eraser, lasso move, text box, page thumbnails, ink persisting across an app restart, PDF import through the system picker, native rendering and thumbnails, annotating, text search and jump to page, annotated and notebook PDF export (re-imported to confirm the ink lands in the right place), and split view. Bugs found on the emulator and fixed are in the commit history.

**Not verified yet:** a physical Galaxy Tab S10 and S Pen. Real pen pressure, palm behaviour and writing latency can only be judged on the device.

## Phase 3 — AI tutor ✅

- [x] `server/`: dependency-free Node backend holding the OpenAI key (Responses API), Bearer access token with constant-time check, SSE streaming and strict-JSON endpoints, 25 MB body limit, rate limit, upstream timeouts and client-disconnect aborts, no prompt logging, 85 tests
- [x] App never holds the OpenAI key; server address in settings, access token in the Android keystore
- [x] Streaming chat with stop, retry, history, interrupted-answer recovery and error states
- [x] Markdown, LaTeX (MathJax → SVG, native), code and table rendering
- [x] Modes: Explain, Teach, Guide me, Quiz me, Check my work, Exam prep, Summarize, plus Study guide
- [x] Choose PDF pages, notebook pages and photos to send; explicit "this will be sent" notice listing every item
- [x] Page references only from `[Title, page N]` markers the app attaches; scanned PDF pages sent as images
- [x] Image and handwriting analysis via vision input (photos, rendered notebook pages)
- [x] Study guides saved and viewable; tutor in course workspaces and split view
- [x] Token usage recorded per request and summarised in Settings
- [x] S Pen side button erases (whole-stroke, partial or off) with a pop-in, fade-out eraser circle

## Phase 4 — Active learning ✅

- [x] Flashcards: decks, cards with LaTeX and images, FSRS-7 scheduling, Again/Hard/Good/Easy with interval previews, learning steps, daily new-card limit, undo, history, mastery and recall
- [x] Practice exams: multiple choice, true/false, short answer, maths, code and handwritten questions; timed/untimed; practice and simulation modes; autosave and resume; deterministic grading; AI grading with manual override; history and retakes
- [x] Weak-topic tracking from exam results
- [x] AI-generated cards (from material or a tutor answer, reviewed as drafts), exams (validated and cleaned) and study guides

**Verified:** typecheck, lint, 199 app tests and 85 server tests. On the Android 16 tablet emulator, against the real Emerald server wired to a local stand-in for OpenAI: server setup in Settings, a streamed tutor answer with headings, display and inline maths, a table and a code block; flashcards made from that answer and saved through the draft review; a study session with learning-step intervals; an AI-generated exam taken as a timed simulation and graded on the device; and a notebook page attached to the tutor, which arrived at the server as a correct image of the page.

**Not verified yet:** real OpenAI responses (needs your key in `server/.env`), the S Pen side button on the physical pen, picking photos and card images from the gallery, AI grading of handwritten answers end to end.

## Phase 5 — Productivity ✅

- [x] Focus mode: per-session notes and a history grouped by day with totals (a full-screen lock-task option was left out: Android's lock-task mode needs device-owner setup that does not fit a personal app)
- [x] Calendar: month, week and day views; custom, all-day and repeating events (daily, weekly on chosen days, monthly; every N; until a date or N times); edit or delete one occurrence or the series
- [x] Reminders for deadlines, exams and events as local notifications, re-planned for the next two weeks on every start and change
- [x] Study plans before exams: free-slot finder over the real calendar, AI-chosen session content (with an offline fallback), confirmed before anything is added, sessions can be ticked off
- [x] Analytics: study time by day/week/month with goal lines, per-course time, streaks and heatmap, flashcard recall and stages, exam scores and trend, strong/weak topics, workload ahead
- [x] Backup and restore as one checksummed `.emerald` archive (database, PDFs, card images) with automatic pre-restore copy, undo and crash recovery; data export as CSV/JSON/Markdown
- [x] Browser preview loads Skia's WebAssembly build, so every screen can be checked without the emulator

**Verified:** typecheck, lint, 328 app tests. In the browser preview at 1280×800: creating courses, an exam and a weekly repeating event through the forms; month, week and day views; editing one occurrence vs the series; making an exam study plan around existing events and logged study and adding it to the calendar; Analytics with logged sessions; focus history notes; Settings cards.

**Not verified yet:** reminders and backup/restore on the tablet (they need the Android app), AI-chosen study-plan content against the real AI server.

## Phase 6 — QA and deployment

- [~] Persistence, offline and lifecycle: ink, exam answers and Studio progress are written when the app is backgrounded; accessibility, security and performance pass done (see IMPLEMENTATION_STATUS 2.52). Still to do on the device
- [~] Portrait/landscape pass: done in the browser preview at phone (390×844), tablet portrait (800×1280) and tablet landscape (1280×800). Screens now choose one or two columns from the space beside the sidebar instead of the device class, which fixed content running off the edge and squeezed columns in portrait. Still to do on the Tab S10 itself
- [~] Performance: budget tests for the handwriting engine on a dense page and for Connections on a 2.7 MB library pass with wide margins; large-PDF rendering and real writing latency still need the tablet
- [x] API failure handling: every AI server failure maps to a clear message with retry (unreachable, bad token, rate limit, too large, no OpenAI key, upstream error, mid-stream error or drop), and a stream that goes silent for 45 s (PC asleep, Wi-Fi lost) now stops with a clear message instead of hanging
- [~] Backup/restore round trip: tested on a simulated device with real SQLite files and folders; still to do on the tablet
- [ ] Production APK installed on the tablet; update-in-place verified
- [x] Semester start and end dates in Settings (Analytics shows "this semester")
- [x] Copy pass: no leftover "coming in Phase N" text, the unused placeholder screen removed
- [x] Developer docs: ARCHITECTURE, DESIGN_SYSTEM, LEARNING_ENGINE, TESTING, KNOWN_ISSUES, CHANGELOG

## Unified backlog (after Phase 5)

Learning, Lab, Studio, workspace and personalisation work from the expanded
spec. Every requirement and its status is in
[IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md). Built so far:

- [x] Progression (XP, ranks, quests, achievements), portfolio
- [x] Notes library: folders, tags, trash, de-duplication, images, links, bookmarks, automatic backups
- [x] Knowledge map, learning evidence, mastery, mistake journal, recall covers
- [x] Modular AI providers, routing, budgets, tutor prompt 2.1 with twenty modes
- [x] Sources, retrieval with citations, job queue, Ask Emerald, live assistance
- [x] Lab simulations, Prediction Lab, Code Lab
- [x] Studio outputs and audio lessons; interactive lessons and page blocks
- [x] Formula library, Why am I stuck, Check my maths, drills, Exam Command Center
- [x] Next step on Home, smart sessions, daily challenges and campaigns
- [x] Saved workspaces, tutor preferences and learner observations, Connections
- [ ] Infinite canvas (planned in docs/infinite-canvas-plan.md)
- [ ] Lecture Time Machine (needs the microphone on the device)
- [ ] Sync between devices (optional)

---

## Known limitations (current)

Kept in one place: [KNOWN_ISSUES.md](KNOWN_ISSUES.md).

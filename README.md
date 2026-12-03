<p align="center">
  <img src="assets/icon.png" width="96" alt="Emerald app icon" />
</p>

<h1 align="center">Emerald</h1>

<p align="center">
  A private, tablet-first study workspace for courses, handwritten notes, lecture PDFs,
  flashcards, practice exams and an AI tutor.<br/>
  Built for the Samsung Galaxy Tab S10 and S Pen. Runs on iPhone too.
</p>

---

Emerald is a personal app, not a product. There are no accounts, subscriptions,
ads or analytics. Everything lives in a SQLite database on the device and works
offline. The only features that reach the network are the AI ones (tutor,
generated cards and exams, AI grading), they go only to an AI server you run
yourself, and only with material you explicitly choose to send.

- **Status:** Phase 5 (calendar, reminders, study plans, analytics, backup) complete. See [ROADMAP.md](ROADMAP.md) for the full checklist.
- **Stack:** Expo SDK 58 · React Native 0.88 · TypeScript (strict) · Expo Router · Reanimated 4 · Gesture Handler 3 · Skia · SQLite · Zustand · ts-fsrs · marked + MathJax · a dependency-free Node server for OpenAI, Anthropic, Gemini, OpenRouter and Ollama

## Contents

- [What works today](#what-works-today)
- [What's coming](#whats-coming)
- [Getting started](#getting-started)
- [Running on the Galaxy Tab S10](#running-on-the-galaxy-tab-s10)
- [Writing with the S Pen](#writing-with-the-s-pen)
- [Building on Windows without the cloud](#building-on-windows-without-the-cloud)
- [Building an installable APK](#building-an-installable-apk)
- [Updating without losing data](#updating-without-losing-data)
- [Environment variables](#environment-variables)
- [AI backend](#ai-backend)
- [Project structure](#project-structure)
- [Architecture](#architecture)
- [Data model and safety](#data-model-and-safety)
- [Design system](#design-system)
- [Testing and quality checks](#testing-and-quality-checks)
- [Known limitations](#known-limitations)

## What works today

| Area | What you can do |
| --- | --- |
| **Overview** | Date and greeting, today's classes/exams/deadlines, open assignments across courses, exams in the next 45 days, a weekly study-time chart against your daily goal, course progress, "continue studying" shortcuts, flashcards due, the running focus session, quick-create buttons. Every number comes from your stored data. |
| **Courses** | Create, edit, archive (with undo) and delete courses. Each has a name, code, professor, colour, icon, semester, weekly class times (lecture/lab/tutorial/seminar with location) and topics. Deleting tells you exactly what is removed and what is kept. |
| **Course workspace** | Tabs for Overview, Notes, Documents, Tasks, Practice and AI Tutor. Overview shows open work, the weekly schedule, a countdown to the next exam, study time for the course and its topics. Tasks lists every assignment and exam. |
| **Assignments** | Title, course, due date and time, priority, notes. Tick off with undo. Overdue and due-soon states. |
| **Exams** | Real exam dates per course with time, duration, location and grade weight. Countdowns everywhere they appear. |
| **Focus** | Pomodoro (custom focus/break/long-break lengths) and stopwatch. Timestamp-based, so it stays correct when the app is backgrounded, the screen is locked or the app is killed and reopened. Completed blocks are logged as study sessions. Distraction-free full-screen view. Local notification when a block or break ends (Android/iOS). History grouped by day with daily totals; tap a session to write notes on it. |
| **Study log** | Log time studied away from the timer. Delete sessions from history. |
| **Calendar** | Month, week and day views of class times, exams, deadlines, logged study and your own events. Events can be all-day or timed, belong to a course, repeat (daily, weekly on chosen days, monthly; every N; until a date or N times) and carry a reminder. Edit or delete one occurrence or the whole series. The day view is an hour grid with overlapping items side by side and a now-line. |
| **Reminders** | Local notifications for assignment deadlines and exams (1 hour to 2 days before, or off) and for events with a reminder. The next two weeks are re-planned whenever the app opens or something changes, so repeating events never run out of reminders. |
| **Study plans** | From any exam: set study hours per week, session length, days and time of day; Emerald finds free slots around everything already in your calendar. With the AI server, the AI decides what each session covers from your weak practice-exam topics and any material you attach; without it, sessions rotate through weak topics (or first pass → practice → mixed review) and end with a timed run. Nothing is added until you confirm; sessions can be ticked off, and replacing a plan keeps the finished ones. |
| **Analytics** | Study time for a week, month, semester (or 90 days) or all time with the change against the previous period, daily and weekly goal completion, time per course, current and longest streak with a 12-week heatmap, flashcard reviews, recall and card stages, practice-exam scores and trend, strongest and weakest topics, and workload ahead. Filter by course. Every number comes from recorded activity. |
| **Backup and restore** | One `.emerald` file (a zip) with the database, every imported PDF and flashcard images, checksummed. Restore validates it, shows what it contains, saves a copy of the current data first (so it can be undone) and swaps everything in only when the whole backup checked out; an interrupted restore is rolled back on the next start. Also "Export my data" as CSV, JSON and Markdown. The AI access token is never included. |
| **Search** | One search across courses (name, code, professor), assignments, exams, notebooks, documents, flashcards and tutor conversations, including message text. |
| **Notebooks** | Handwritten notes on a continuous, zoomable page stack. Pressure-sensitive pen, pencil and highlighter; whole-stroke and partial erasers; lasso select to move, resize, recolour or delete; text boxes; lines, rectangles and ellipses; undo and redo. Seven papers: blank, lined, grid, dotted, engineering, Cornell, isometric. Add, duplicate, reorder and delete pages; change paper per page. Everything saves as you write. Export to a vector PDF. |
| **Documents** | Import PDFs from the Android file picker (the original is copied, never changed). Continuous scrolling with pinch-zoom, page thumbnails, bookmarks, text search, resume where you left off. Switch to annotate mode to write, highlight and add text on the pages; annotations are stored separately and export into an annotated PDF that keeps the original pages sharp and searchable. |
| **Split view** | Any two of a document, a notebook and the AI tutor side by side with a draggable divider, from the editor's header. |
| **AI Tutor** | Conversations with twenty modes in four groups (Learn, Practice, Check, Create), including Guided learning (hints, never the full answer unless you ask), Problem-first discovery, First principles, Why am I stuck (one diagnostic question at a time), Bridge builder, Invent it yourself, Active recall, Teach it back, Check my work (finds the earliest consequential mistake), an applied scenario with a staged rubric, Exam prep, Summarize and Study guide. The tutor prompt is versioned (2.0.0) and treats attached material as untrusted data. Answers stream in and render Markdown, LaTeX (inline and display), code blocks and tables. Attach PDF pages, notebook pages (sent as images, so handwriting is read) and photos; a notice lists exactly what will be sent before you press send, and answers cite only real `[Title, page N]` markers. Stop, retry, errors with a retry button, history, and per-message token counts. Turn any answer into flashcards or save it as a study guide. Each course has its own tutor tab. |
| **Flashcards** | Decks per course, cards with Markdown/LaTeX and an image per side, FSRS-7 scheduling (ts-fsrs) with Again/Hard/Good/Easy showing each next interval, learning steps, 20 new cards per deck per day, undo, review history, mastery (new, learning, young, mastered) and 30-day recall. Generate cards with AI from selected PDF or notebook pages, or from a tutor answer; drafts open for editing before anything is saved. |
| **Practice exams** | Write exams with multiple choice (single or select-all), true/false, short answer, maths (numeric with tolerance, fractions, `pi`), code and handwritten (S Pen) questions, or generate them with AI from your material. Take them untimed or timed, in Practice mode (check as you go) or Simulation (answers hidden until submit); answers autosave and an unfinished attempt resumes. Deterministic grading on the device, AI grading for free-form answers and handwriting, manual override on every question, attempt history and retakes. **Weak topics** ranks topics by accuracy across all graded answers. |
| **Settings** | Name, light/dark/system theme, week start, daily and weekly goals, focus defaults, default paper, pen colour and width, finger drawing, S Pen side-button action, AI server address and access token, model choice (fast/standard/best), AI provider (Auto or a specific one) and model override, privacy (Any provider / Local only), the model that gave the last answer, AI usage this month, reminders, backup and restore, data export, semesters, schema info. |
| **Navigation** | Collapsible sidebar on tablets (≥768 dp wide); bottom bar plus a "More" sheet on phones. Android back returns to Overview from any destination. |

Nothing in the app is a decorative button that does nothing.

## What's coming

| Phase | Focus |
| --- | --- |
| 6 | On-device QA on the Tab S10 and the production APK |

Details and progress live in [ROADMAP.md](ROADMAP.md).

## Getting started

### Prerequisites

| Tool | Version | Notes |
| --- | --- | --- |
| Node.js | 20 LTS or newer (developed on 26 LTS) | `node -v` |
| Git | any recent | |
| An Expo account | free | only needed for cloud builds: <https://expo.dev/signup> |
| Android Studio | optional | only for running an emulator or building locally |

### Install

```bash
git clone https://github.com/Blasted-ctrl/Emerald.git
cd Emerald
npm install
```

Always add native packages with `npx expo install <package>` so versions match the SDK.

### Start developing

Emerald uses native modules (SQLite, Skia, Reanimated, notifications), so the
normal way to run it is a **development build**, which is a debug version of
Emerald installed on the tablet that loads JavaScript from your computer.

```bash
# 1. One time: build and install the development client (see the APK section)
npx eas-cli@latest build --platform android --profile development

# 2. Every day: start the dev server, then open Emerald on the tablet
npm start
```

The tablet and the computer must be on the same Wi-Fi network. Scan the QR code
from the terminal or type the URL shown into the development client.

Other ways to run:

```bash
npm run start:go     # Expo Go, for quick looks (untested on device; Phase 2's native stylus module will need the dev build)
npm run android      # local native build to a connected device/emulator (needs Android Studio + JDK 17)
npm run web          # browser preview for quick UI work; data is stored in the browser (copies Skia's canvaskit.wasm into public/ first)
```

## Running on the Galaxy Tab S10

1. On the tablet, open **Settings → About tablet → Software information** and tap **Build number** seven times to enable Developer options.
2. In **Developer options**, turn on **USB debugging** (only needed for `adb` or `npm run android`).
3. Allow installing apps from your browser or file manager when Android asks (needed to sideload an APK).
4. Install the development build or the preview APK (below), then open Emerald.

## Writing with the S Pen

- **The pen writes, fingers navigate.** One finger scrolls, two fingers pinch to zoom, and anything that is not a finger (the S Pen, a mouse) writes. Because finger and palm contacts never draw while finger drawing is off, resting your hand on the screen is safe.
- **Finger drawing** (the hand button in the toolbar, or Settings → Notebooks and pen) lets one finger write; two fingers then scroll.
- **Pressure** comes from the pen's reported pressure through Android's `MotionEvent`; the pen line thins at light pressure. Fingers and mice draw at a fixed medium pressure.
- **Tools:** pen, pencil, highlighter, eraser (tap it again to switch between whole-stroke and partial), lasso, text, and shapes (line, rectangle, ellipse).
- **Side button = eraser.** Hold the S Pen's side button while writing and the pen erases whatever the circle touches, whatever tool is selected; let go and it writes again. Settings → Notebooks and pen → **S Pen side button** switches it between the whole-stroke eraser, the partial eraser, or off. (Samsung reports button-held touches with its own event codes, which React Native ignores; the local module `modules/emerald-stylus` translates them.)
- **Lasso:** circle ink or text, then drag inside the dashed box to move it or pull the corner dot to resize. Recolour or delete from the toolbar.
- In a document, tap the pen icon in the header to switch between reading (the pen scrolls) and annotating (the pen writes).
- Android 14+ may offer its own "handwriting to text" when the pen taps a text box. That is the system feature and works with Emerald's text tool.

These behaviours were verified with injected stylus events on an emulator, not yet with a physical S Pen. See [Known limitations](#known-limitations).

## Building on Windows without the cloud

You can build and run Emerald locally instead of using EAS. This machine was set up with:

| Component | Location |
| --- | --- |
| JDK 17 (Microsoft OpenJDK) | `JAVA_HOME` user variable |
| Android SDK, NDK 27.1, CMake 3.22.1, platform 37, Android 16 tablet image | `C:\Android\Sdk` (`ANDROID_HOME` user variable, tools on `PATH`) |
| Tablet emulator | AVD `emerald_tablet` (Pixel Tablet, 2560×1600) |

```powershell
emulator -avd emerald_tablet          # start the tablet emulator (or plug in the Tab S10 with USB debugging)
npx expo run:android                  # build the debug app, install it and start Metro
```

On a slow first build, `npx expo run:android` can take 10 to 15 minutes; later builds take about a minute.

React Native's C++ build produces file paths longer than Windows' 260-character limit. The config plugin in
[`plugins/with-windows-cmake-paths.js`](plugins/with-windows-cmake-paths.js) sets `CMAKE_OBJECT_PATH_MAX` so CMake
shortens them; nothing on your system needs to change. If you ever see `Filename longer than 260 characters`,
delete `android/app/.cxx` and build again.

## Building an installable APK

Emerald is signed with its own permanent release key. Every APK you install
over a previous one must be signed with **the same key**, so the key is created
once and reused for every build.

### One time: create the signing key

```powershell
powershell -ExecutionPolicy Bypass -File scripts\create-release-key.ps1
```

You choose the password; the script creates `%USERPROFILE%\.emerald\emerald-release.keystore`
and stores the signing settings in `%USERPROFILE%\.gradle\gradle.properties`
(outside the repository; that file holds the password in plain text, so treat it as
sensitive). **Back up the keystore and the password.** Without them you cannot
update the installed app; you would have to uninstall it, which deletes its data.

### Build the APK

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-apk.ps1
```

The signed APK lands in `dist\Emerald-<version>-<versionCode>.apk` (the `dist`
folder is not committed). It contains code for ARM devices such as the Tab S10
and for the x86_64 emulator. A release build refuses to run if the key is not set
up, so it can never accidentally be signed with the public debug key.

### Install it on the Galaxy Tab S10

Either:

- **Over USB:** enable USB debugging (see [Running on the Galaxy Tab S10](#running-on-the-galaxy-tab-s10)), connect the tablet, then
  ```powershell
  adb install -r dist\Emerald-0.1.0-1.apk
  ```
  `-r` replaces an installed copy and keeps its data.
- **Without a cable:** copy the APK to the tablet (USB file transfer, Google Drive,
  Quick Share), open it in **My Files**, and allow installing from that app when
  Android asks.

Emerald appears in the app drawer. The release APK runs on its own; it does not
need Metro or a computer.

### Cloud builds with EAS (optional)

The `eas.json` profiles also produce APKs on Expo's servers. To keep updates
installable, EAS must sign with the same key: create `credentials.json` (it is
git-ignored) pointing at the keystore, set `"credentialsSource": "local"` on the
profile you use, then run `npm run build:apk:production`. Never let EAS generate
a new Android keystore for Emerald.

## Updating without losing data

Your data stays when you install a newer Emerald as long as three things hold:

1. **Same application id** (`com.emerald.study`), fixed in `app.config.ts`.
2. **Same signing key**: the keystore from `scripts/create-release-key.ps1`.
   Never replace it, and never uninstall the app to "fix" an install error
   (uninstalling deletes the data).
3. **Higher version code**: raise `ANDROID_VERSION_CODE` in `app.config.ts`
   by one before building an update. Android refuses a lower or equal code.

On first launch after an update, Emerald runs any pending database migrations
inside a transaction. If a migration fails, the database stays at its previous
version and the app shows an error instead of continuing with half-migrated
data. Migrations are append-only and never delete user data. Before a big update,
make a backup in **Settings → Backup and restore** and keep the file somewhere
off the tablet (Google Drive, a computer).

## Environment variables

Copy `.env.example` to `.env.local`.

| Variable | Where | Purpose |
| --- | --- | --- |
| `EXPO_PUBLIC_AI_BASE_URL` | app | Optional default for Settings → AI server address. Public, not a secret. |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY` | `server/.env` only | Provider keys used by the backend (set any of them). Never put them in the app or commit them. |
| `OLLAMA_BASE_URL` | `server/.env` | Local Ollama models, no key. The only provider allowed under Local only. |
| `EMERALD_ACCESS_TOKEN` | `server/.env` only | Shared secret the app sends as a Bearer token; entered on the tablet in Settings (stored in the keystore). |
| `<PROVIDER>_MODEL_FAST` / `_STANDARD` / `_BEST` | `server/.env` | Model ids behind the three model choices, per provider. |
| `EMERALD_PROVIDER_ORDER`, `EMERALD_ROUTE_<TASK>`, `EMERALD_DAILY_TOKEN_BUDGET` | `server/.env` | Routing preference and an optional daily cloud-token cap. See [AI_PROVIDER_GUIDE.md](AI_PROVIDER_GUIDE.md). |

Anything prefixed `EXPO_PUBLIC_` is compiled into the app bundle and readable by
anyone with the APK, so secrets never use that prefix.

## AI backend

The tutor, card and exam generation and AI grading go through a small server
you run yourself (`server/`). It holds the provider keys; the app never contains
them and never talks to a provider directly. The server can use OpenAI,
Anthropic, Google Gemini, OpenRouter and a local Ollama, and picks one per
request by capability and your preference. These are developer API keys; a
ChatGPT or Claude app subscription is not API access, and Emerald never
automates consumer apps.

```
Tablet (Emerald)  ──HTTPS/LAN, Bearer access token──▶  server/ (Node, no dependencies)  ──provider keys──▶  OpenAI · Anthropic · Gemini · OpenRouter · Ollama (local)
```

**Run it on your PC** (same Wi-Fi as the tablet):

```powershell
cd server
copy .env.example .env      # then edit .env: set at least one provider key (or OLLAMA_BASE_URL)
npm run token               # prints a random access token; put it in .env as EMERALD_ACCESS_TOKEN
npm start                   # prints the address to use, e.g. http://192.168.1.20:8787
```

Windows asks whether Node may use the network the first time; allow it on
**private** networks. Then in Emerald open **Settings → AI server**, enter the
address and the access token, and tap **Save and test**. The token is stored in
Android's keystore (`expo-secure-store`), not in the database.

- **Models:** each provider maps the three choices (Fast, Standard, Best) to
  models from `server/.env`. Pick one in Settings.
- **Providers and privacy:** **Settings → AI** offers Auto or any provider the
  server reports, an optional model override, and privacy **Any provider** or
  **Local only** (Ollama only; never falls back to the cloud). The model that
  answered is shown under each tutor answer and in Settings. Routing rules,
  budgets, retries and a Tailscale evaluation are in
  [AI_PROVIDER_GUIDE.md](AI_PROVIDER_GUIDE.md).
- **Endpoints:** `GET /health`, `POST /v1/chat` (streams Server-Sent Events) and
  `POST /v1/json` (structured output against a JSON schema). Requests are
  limited to 25 MB and 60 per minute; prompts and images are never logged.
- **Usage:** every AI request records its token usage in the local `ai_usage`
  table; Settings shows this month's totals per feature.
- **Hosting elsewhere:** any Node 22+ host works. Keep the provider keys and
  `EMERALD_ACCESS_TOKEN` in that host's secret settings and use HTTPS.

Details, the full API and its tests are in [server/README.md](server/README.md).

### What is sent, and when

Nothing leaves the device until you press send. Above every composer and
generate button Emerald lists exactly what goes with the request (for example
"Lecture 4: pages 3–5, 9" or "Calc notes (notebook): page 2 as images").

- **PDF pages** that have a text layer are sent as text, each page wrapped in a
  marker like `[Lecture 4, page 7]`. Scanned pages are rendered and sent as images
  with the same marker.
- **Notebook pages** are rendered (paper, ink, text boxes) and sent as images so
  handwriting and diagrams can be read.
- **Photos** (camera or gallery) are scaled down to 1600 px and sent with that
  one message only; they are never stored in the database.
- The tutor is instructed to cite only those markers and to say when something
  is not in your material. It cannot see pages you did not attach, so it has no
  real page numbers to invent from.

## Project structure

```
emerald/
├── app.config.ts          App name, package id, plugins, icons, splash
├── eas.json               development / preview / production APK profiles
├── assets/                Icons and splash (generated from the Emerald mark)
├── src/
│   ├── app/               Expo Router routes only (thin files that render feature screens)
│   │   ├── _layout.tsx    Providers, database boot, root stack, modal routes
│   │   ├── (tabs)/        Top-level destinations (sidebar / bottom bar)
│   │   └── *-form.tsx     Create/edit sheets, search, "More"
│   ├── components/        Shared UI: design-system primitives, BrandMark, CourseIcon
│   ├── features/          One folder per area: screens, feature components, queries
│   │   ├── dashboard/  courses/  assignments/  exams/  focus/
│   │   ├── ink/           Handwriting engine: model, geometry, outlines, paper, Skia drawing
│   │   │   └── surface/   Paged ink surface: gestures, viewport, controller, undo history, text
│   │   ├── notebooks/  documents/  editor/ (split view)  export/ (PDF)
│   │   ├── tutor/         AI tutor: chat engine, modes and prompts, study guides
│   │   ├── flashcards/    Decks, FSRS scheduling (srs.ts), study session, AI card generation, drafts
│   │   ├── practice/      Practice exams: question model, grading, AI generation and grading, handwriting pad
│   │   ├── material/      Picker for PDF pages, notebook pages and photos, and the "what will be sent" notice
│   │   ├── calendar/      Month/week/day views, events and recurrence, reminders
│   │   ├── planner/       Exam study plans: free-slot finder and AI session topics
│   │   ├── analytics/     Analytics metrics (pure) and SVG charts
│   │   ├── backup/        Backup and restore card
│   │   ├── search/  settings/  navigation/
│   ├── components/rich/   Markdown + LaTeX renderer (marked tokens → RN, MathJax TeX → SVG, no WebView)
│   ├── database/
│   │   ├── client.ts      Opens SQLite, enables foreign keys/WAL, runs migrations
│   │   ├── migrations/    Ordered, append-only schema migrations
│   │   └── repositories/  All SQL lives here, behind small typed functions
│   ├── services/          Platform services (notifications, PDF import and rendering)
│   │   └── ai/            AI server client (SSE streaming, JSON), connection settings, material builder
│   ├── stores/            Zustand stores: settings, focus timer, overlays, data versions
│   ├── hooks/             useQuery, useNow, useLayout
│   ├── theme/             Tokens, colour palettes, ThemeProvider
│   ├── types/             Domain models
│   └── utils/             Dates, ids, navigation helpers
├── modules/
│   ├── emerald-pdf/       Local Expo module: PDF page rendering and text (Kotlin PdfRenderer, Swift PDFKit)
│   └── emerald-stylus/    Local Expo module: S Pen side button / eraser state (Android)
├── server/                AI backend (Node, no dependencies): holds the provider keys, routes and streams answers
├── plugins/               Expo config plugins (Windows C++ path fix, release signing)
├── scripts/               Release key and local APK build scripts
├── tests/                 Jest tests (repositories run real SQL via node:sqlite)
├── ROADMAP.md
└── README.md
```

> Routes live in `src/app` rather than a root `app/` because that is the Expo SDK 58 default and keeps all source under `src/`.

## Architecture

```
Screen (features/*)  ──reads──▶  useQuery(fetcher, tables)  ──▶  repositories  ──▶  SQLite
        │                                ▲
        └──writes──▶  mutate(tables, fn) ─┘ bumps table versions → dependent queries refetch
```

- **Repositories are pure.** They take a database handle and run SQL. They do not
  know about React or the UI, which is why tests can run them against an
  in-memory SQLite database.
- **Reads** go through `useQuery`, which re-runs when any table it depends on
  changes. There is no global cache to keep in sync.
- **Writes** go through `mutate([...tables], write)`, which invalidates exactly
  the tables touched.
- **Zustand** holds app state that is not table data: settings (persisted to the
  `settings` table), the running focus session (persisted so it survives
  restarts), and the confirm dialog and toasts.
- **Time** is read through `useNow()`, one shared clock, so rendering stays pure
  and only components that show time re-render.
- **Forms** load their data first, then mount with initial values, so editing
  never fights with background refreshes. Unsaved changes ask before closing,
  including the Android back gesture.

### Handwriting engine

```
gesture (UI thread) ──▶ live stroke shared value ──▶ Skia path drawn every frame
        │ pen up
        ▼
InkController (JS) ──▶ SQLite (saved immediately) ──▶ page picture re-recorded ──▶ live stroke cleared
```

- Every page is **1000 units wide**; ink is stored in those units, so it does not
  depend on zoom, screen density or orientation. PDF pages use the same space, which
  is what keeps annotations anchored.
- The pen's outline (width following pressure, round caps) is computed by the same
  worklet code on the UI thread while you write and on the JS thread once committed,
  so a stroke does not change shape when you lift the pen.
- Committed strokes are recorded into one Skia picture per page; only pages near the
  viewport are drawn, and PDF page images are requested at a resolution that follows
  the zoom and dropped when they scroll far away.
- Undo and redo are a list of "these strokes left, these arrived" operations, so every
  edit (writing, erasing, partial erasing, moving, recolouring, text) undoes the same way.
- `inkRepo` stores strokes as 5-byte points in BLOBs for notebooks and PDF annotations alike.

## Data model and safety

The first migration creates the full normalized schema for every phase, so
later features add behaviour rather than reshape tables:

`settings`, `semesters`, `courses`, `course_meetings`, `topics`, `assignments`,
`exams`, `calendar_events`, `notebooks`, `notebook_pages`, `strokes`,
`page_elements`, `documents`, `document_bookmarks`, `pdf_annotations`,
`flashcard_decks`, `flashcards`, `flashcard_reviews`, `practice_exams`,
`questions`, `exam_attempts`, `attempt_answers`, `study_sessions`,
`ai_conversations`, `ai_messages`, and since migration 3 `ai_usage` and
`study_guides`. Migration 4 gave calendar events reminders, deleted occurrences of repeating series, exam study-plan links and a done mark. Migration 3 also gave flashcards the full FSRS-7 memory state
(and each review the data needed to undo it exactly), questions a topic label,
tolerance and language, and conversations their attached material (references
only; photos are never stored).

- **Foreign keys are enforced** and every relationship is indexed.
- **Text ids** (time-ordered) instead of auto-increment integers, ready for optional sync later.
- **Timestamps** are epoch milliseconds.
- **Deleting a course** removes only what belongs to it (class times, topics,
  assignments, exam dates) and keeps your own work (notebooks, documents, decks,
  practice exams, conversations, study history) as unfiled. The confirmation
  lists both groups with counts before anything happens.
- **Handwriting** is stored as vector strokes with bounding boxes for fast
  hit-testing, never as flattened images. **PDFs** are copied into Emerald and kept
  untouched; annotations live in their own table in page-relative coordinates
  (migration 2 gave them the same binary ink storage as notebooks).
- **Nothing is deleted silently.** Destructive actions confirm; reversible ones
  (completing an assignment, archiving a course) offer Undo.

## Design system

Emerald should feel like a calm desk, not a dashboard template.

- **Colour:** quiet ink/paper neutrals (`#0D1117`/`#161B22` dark, `#F6F8F7`/`#FFFFFF`
  light). Emerald is used sparingly: the primary action, the selection, and the
  figure that matters. In light mode the primary button uses deep emerald
  `#047857` so white text passes contrast; in dark mode `#10B981` carries dark text.
- **Signature detail:** each course's colour appears as a narrow binder-divider
  tab on the leading edge of anything that belongs to it, and nowhere else.
- **Type:** Inter for the interface (400/500/600), JetBrains Mono for figures,
  times and counts with tabular digits so numbers never shift.
- **Spacing and shape:** 4 pt grid; radii 6/10/14/18 with nested radii kept concentric.
- **Motion:** one easing curve, 140–360 ms, a 0.97 press scale, one short staggered
  entrance on Overview. Reduced-motion settings are respected.
- **Touch:** controls are at least 40–44 dp with extended hit areas; every
  icon-only control has an accessibility label.

Tokens live in [`src/theme/tokens.ts`](src/theme/tokens.ts) and
[`src/theme/colors.ts`](src/theme/colors.ts).

## Testing and quality checks

```bash
npm run typecheck   # tsc --noEmit (strict)
npm run lint        # ESLint (expo config + React Compiler rules) + Prettier compatibility
npm test            # Jest
npm run check       # all three
npx expo-doctor     # SDK and dependency health
```

The repository tests run the real migrations and SQL against Node's built-in
SQLite, covering cascade/unfile behaviour on course deletion, ordering, search
escaping, settings validation, study-time aggregation across midnight, notebook
page ordering and duplication, and ink storage for notebooks and PDFs. The focus
timer is tested as a pure state machine. The ink engine is tested for encoding,
hit-testing, partial erase, lasso, outlines, paper geometry, the viewport and
undo history; the PDF export test checks that exported ink lands where it was
written on the page.

Phases 3 and 4 added tests for the stream parser (events split at every byte),
the Markdown/LaTeX renderer (math extraction, currency, unfinished formulas while
streaming, TeX → SVG), the tutor and usage repositories, page-range parsing,
flashcards (queue order, daily new-card limit, review and exact undo, stats,
AI card cleaning), and practice exams (grading for every question type, partial
credit, numeric tolerance, attempts, overrides, weak-topic maths, cleaning of
AI-generated questions). The server has its own 169 tests (`cd server; npm test`)
against a fake OpenAI and stubbed `fetch` for every provider (streaming, JSON,
errors, aborts), plus routing (Local only never reaches the cloud), budget and
retry rules.

Phase 5 added tests for repeat rules (intervals, weekdays, month ends, deleted
occurrences, daylight-saving changes), the day-view layout, the study-plan slot
finder and its topic fallback, analytics (periods, streaks, deltas, goals,
midnight-spanning sessions, DST) and backup (manifest validation, checksums,
path remapping between installs, CSV escaping, and full backup → restore → undo
round trips with simulated crashes).

Phase 6 so far added AI client failure tests (unreachable server, bad token,
rate limit, oversized request, missing OpenAI key, upstream errors, a stream that
reports an error, drops or goes silent, and stopping) and a performance budget
for the handwriting engine on a dense page (1,500 strokes, about 90,000 points:
outlines in ~36 ms and storage round trip in ~43 ms on a desktop CPU; the eraser's
hit test per move is far below a frame). 342 app tests in total.

## Known limitations

- **Not yet run on a physical Galaxy Tab S10 or S Pen.** Phases 1 and 2 were verified
  with the automated checks and on an Android 16 tablet emulator with injected stylus
  input. Real pen pressure, writing latency and palm behaviour still need a session on
  the tablet.
- The S Pen side-button eraser could not be tried on the emulator (it cannot press
  a pen button); it is built from Android's and Samsung's documented event codes and
  needs a check with the real pen. No hover cursor yet.
- AI features were verified end to end on the emulator against the real Emerald
  server with a stand-in for OpenAI, not against OpenAI itself. Where OpenAI reports
  token usage in streamed answers is read defensively; if it differs, usage shows as
  zero rather than breaking anything.
- Anthropic, Gemini, OpenRouter and Ollama are implemented from their documented
  APIs and tested only against stubbed responses; none has been called live yet.
  Their default model ids may need overriding in `server/.env`.
- Photos attached to a tutor message are sent once and not stored, so retrying that
  answer after an app restart goes without them.
- Flashcard and exam keyboard shortcuts work in the web preview only.
- Text search finds the page and shows a snippet; it does not highlight the match on
  the page. Search needs Android 15+ (text extraction) and a PDF with a text layer.
- Annotated export skips annotations on rotated PDF pages (it reports how many).
- Text boxes use the standard PDF font on export, so characters outside Latin-1
  (for example ∫ or ✓) export as `?`.
- On Android 14+, exact-time notifications need the exact-alarm permission, which
  is not requested yet, so a focus-end notification can arrive slightly late.
  The timer itself is always correct.
- Keyboard shortcuts are not wired up yet.
- Backup and restore are tested against a simulated device (real SQLite files and
  folders) but not yet on the tablet; make a backup and check it before relying on it.
- Phase 5 screens were checked in the browser preview at tablet size, not on the
  tablet; reminders and backup need the Android app.

See [ROADMAP.md](ROADMAP.md) for the complete list.

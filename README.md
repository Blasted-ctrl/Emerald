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
offline. The only feature that will ever reach the network is the AI tutor, and
only for material you explicitly choose to send.

- **Status:** Phase 1 (Foundation) complete. See [ROADMAP.md](ROADMAP.md) for the full checklist.
- **Stack:** Expo SDK 58 · React Native 0.88 · TypeScript (strict) · Expo Router · Reanimated 4 · SQLite · Zustand

## Contents

- [What works today](#what-works-today)
- [What's coming](#whats-coming)
- [Getting started](#getting-started)
- [Running on the Galaxy Tab S10](#running-on-the-galaxy-tab-s10)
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
| **Focus** | Pomodoro (custom focus/break/long-break lengths) and stopwatch. Timestamp-based, so it stays correct when the app is backgrounded, the screen is locked or the app is killed and reopened. Completed blocks are logged as study sessions. Distraction-free full-screen view. Local notification when a block or break ends (Android/iOS). |
| **Study log** | Log time studied away from the timer. Delete sessions from history. |
| **Calendar** | Week agenda combining class times, exams, deadlines and logged study, with week navigation. |
| **Search** | One search across courses (name, code, professor), assignments, exams, notebooks, documents, flashcards and tutor conversations, including message text. |
| **Settings** | Name, light/dark/system theme, week start, daily and weekly goals, focus defaults, semesters, schema info. |
| **Navigation** | Collapsible sidebar on tablets (≥768 dp wide); bottom bar plus a "More" sheet on phones. Android back returns to Overview from any destination. |

Destinations for later phases (Notebooks, Documents, AI Tutor, Practice exams,
Flashcards, Analytics) open an honest "not built yet" page that says which phase
delivers them. Nothing in the app is a decorative button that does nothing.

## What's coming

| Phase | Focus |
| --- | --- |
| 2 | Handwriting engine on Skia with a native Android stylus module (pressure, tool type, hover, palm rejection), paper templates, multi-page notebooks, PDF import, rendering and annotation, split view |
| 3 | Secure AI backend, streaming tutor with seven modes, LaTeX/Markdown/code rendering, document-grounded answers with real page references |
| 4 | Flashcards with FSRS spaced repetition, practice exams with deterministic and AI-assisted grading, weak-topic tracking |
| 5 | Full calendar (month/day, recurring events, study plans), analytics, backup and restore |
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
npm run web          # browser preview for quick UI work; data is stored in the browser
```

## Running on the Galaxy Tab S10

1. On the tablet, open **Settings → About tablet → Software information** and tap **Build number** seven times to enable Developer options.
2. In **Developer options**, turn on **USB debugging** (only needed for `adb` or `npm run android`).
3. Allow installing apps from your browser or file manager when Android asks (needed to sideload an APK).
4. Install the development build or the preview APK (below), then open Emerald.

Use the S Pen for handwriting once Phase 2 lands; finger gestures stay reserved for scrolling, zooming and navigation.

## Building an installable APK

Builds run on Expo's EAS servers, so you do not need Android Studio. EAS also
creates and stores the Android signing key, which keeps every future build
installable over the previous one.

```bash
# One time: sign in and link the project
npx eas-cli@latest login
npx eas-cli@latest init
```

`eas init` prints a project id. Paste it into `EAS_PROJECT_ID` at the top of
[`app.config.ts`](app.config.ts) and commit it.

| Profile | Command | What you get |
| --- | --- | --- |
| development | `npm run build:dev` | Debug APK with the dev client, for `npm start` |
| preview | `npm run build:apk:preview` | Standalone release APK to try a version |
| production | `npm run build:apk:production` | Standalone release APK for daily use (version code auto-increments) |

When a build finishes, EAS shows a link and a QR code. Open it on the tablet to
download and install the APK. Alternatively download it to your computer and run:

```bash
adb install -r path/to/emerald.apk
```

`-r` replaces the installed app and keeps its data.

All profiles produce APKs (not Play Store bundles); the app id is
`com.emerald.study` and it never needs to be published to Google Play.

## Updating without losing data

Your data stays when you install a newer Emerald as long as three things hold,
and the project is set up so they do:

1. **Same application id** (`com.emerald.study`) — fixed in `app.config.ts`.
2. **Same signing key** — EAS keeps one keystore for the project. Never run
   `eas credentials` to replace it, and never uninstall the app to "fix" an
   install error (uninstalling deletes the data).
3. **Higher version code** — the production profile auto-increments it
   (`appVersionSource: remote`).

On first launch after an update, Emerald runs any pending database migrations
inside a transaction. If a migration fails, the database stays at its previous
version and the app shows an error instead of continuing with half-migrated
data. Migrations are append-only and never delete user data. A full backup and
restore feature arrives in Phase 5; until then, keep the tablet's own backups on.

## Environment variables

Copy `.env.example` to `.env.local`.

| Variable | Where | Purpose |
| --- | --- | --- |
| `EXPO_PUBLIC_AI_BASE_URL` | app | URL of the Emerald AI backend (Phase 3). Public, not a secret. |
| `OPENAI_API_KEY` | `server/.env` only | Used by the backend. Never put it in the app or commit it. |

Anything prefixed `EXPO_PUBLIC_` is compiled into the app bundle and readable by
anyone with the APK, so secrets never use that prefix.

## AI backend

Arrives in Phase 3. The plan, so the app side is ready for it:

- A small Node service in `server/` that holds the OpenAI key and proxies streaming requests.
- The tablet authenticates with a per-device token stored in the platform keystore (`expo-secure-store`).
- The app sends only the documents and pages you select, after showing exactly what will be sent.
- Usage (tokens per message) is recorded in the local `ai_messages` table.

Run instructions (`npm run server`) will be documented here when it lands.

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
│   │   ├── calendar/  search/  settings/  navigation/  planned/
│   ├── database/
│   │   ├── client.ts      Opens SQLite, enables foreign keys/WAL, runs migrations
│   │   ├── migrations/    Ordered, append-only schema migrations
│   │   └── repositories/  All SQL lives here, behind small typed functions
│   ├── services/          Platform services (local notifications)
│   ├── stores/            Zustand stores: settings, focus timer, overlays, data versions
│   ├── hooks/             useQuery, useNow, useLayout
│   ├── theme/             Tokens, colour palettes, ThemeProvider
│   ├── types/             Domain models
│   └── utils/             Dates, ids, navigation helpers
├── tests/                 Jest tests (repositories run real SQL via node:sqlite)
├── ROADMAP.md
└── README.md
```

`modules/` (native stylus integration) and `server/` (AI backend) are added in
Phases 2 and 3.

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

## Data model and safety

The first migration creates the full normalized schema for every phase, so
later features add behaviour rather than reshape tables:

`settings`, `semesters`, `courses`, `course_meetings`, `topics`, `assignments`,
`exams`, `calendar_events`, `notebooks`, `notebook_pages`, `strokes`,
`page_elements`, `documents`, `document_bookmarks`, `pdf_annotations`,
`flashcard_decks`, `flashcards`, `flashcard_reviews`, `practice_exams`,
`questions`, `exam_attempts`, `attempt_answers`, `study_sessions`,
`ai_conversations`, `ai_messages`.

- **Foreign keys are enforced** and every relationship is indexed.
- **Text ids** (time-ordered) instead of auto-increment integers, ready for optional sync later.
- **Timestamps** are epoch milliseconds.
- **Deleting a course** removes only what belongs to it (class times, topics,
  assignments, exam dates) and keeps your own work (notebooks, documents, decks,
  practice exams, conversations, study history) as unfiled. The confirmation
  lists both groups with counts before anything happens.
- **Handwriting** will be stored as vector strokes with bounding boxes for fast
  hit-testing, never as flattened images. **PDFs** are kept untouched; annotations
  live in their own table in page-relative coordinates.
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
escaping, settings validation, and study-time aggregation across midnight. The
focus timer is tested as a pure state machine, including sessions that sleep
through phase boundaries.

## Known limitations

- Not yet run on a physical Galaxy Tab S10 or an Android emulator. Phase 1 was
  verified with the automated checks above and in the web preview at tablet and
  phone sizes.
- S Pen pressure, hover and palm rejection are Phase 2 work and are not claimed yet.
- On Android 14+, exact-time notifications need the exact-alarm permission, which
  is not requested yet, so a focus-end notification can arrive slightly late.
  The timer itself is always correct.
- Keyboard shortcuts are planned alongside the notebook editor.

See [ROADMAP.md](ROADMAP.md) for the complete list.

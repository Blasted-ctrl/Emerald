# Architecture

How Emerald is put together: the layers, how data moves, where each kind of
code lives, and the rules that keep it that way. For the learning models see
[LEARNING_ENGINE.md](LEARNING_ENGINE.md); for the look see
[DESIGN_SYSTEM.md](DESIGN_SYSTEM.md); for the AI server see
[AI_PROVIDER_GUIDE.md](AI_PROVIDER_GUIDE.md).

## Contents

- [Shape of the system](#shape-of-the-system)
- [Layers](#layers)
- [Reading and writing data](#reading-and-writing-data)
- [Database](#database)
- [Routing and screens](#routing-and-screens)
- [Handwriting engine](#handwriting-engine)
- [AI path](#ai-path)
- [Sources, retrieval and background jobs](#sources-retrieval-and-background-jobs)
- [Code Lab sandbox](#code-lab-sandbox)
- [Backup](#backup)
- [Native modules](#native-modules)
- [Rules](#rules)

## Shape of the system

```
┌──────────── Tablet (Expo app) ────────────┐        ┌──── Your computer ────┐
│ Screens (src/features)                     │        │ Emerald AI server     │
│   │ useQuery / mutate                      │  HTTPS │ (server/, Node, no    │
│ Repositories (src/database/repositories)   │◀──────▶│  dependencies)        │
│   │ SQL                                    │ token  │   │ provider keys     │
│ SQLite (WAL, foreign keys)  Files (PDFs)   │        │   ▼                   │
└────────────────────────────────────────────┘        │ OpenAI · Anthropic ·  │
                                                      │ Gemini · OpenRouter · │
                                                      │ Ollama (local)        │
                                                      └───────────────────────┘
```

Everything a learner makes lives on the device and works offline. The only
network traffic is to the learner's own AI server, which holds the provider
keys; the app never holds a provider key.

## Layers

| Layer | Where | Knows about |
| --- | --- | --- |
| Routes | `src/app` | Expo Router only. Thin files that render a feature screen |
| Screens and feature logic | `src/features/<area>` | React, hooks, repositories, stores |
| Shared UI | `src/components` | Theme tokens; no data access |
| Repositories | `src/database/repositories` | A `SqlDatabase` handle and SQL. No React |
| Migrations | `src/database/migrations` | Schema only |
| Services | `src/services` | Platform APIs: AI client, jobs, backup, notifications, PDF import and rendering |
| Stores | `src/stores` | Zustand state that is not table data |
| Theme | `src/theme` | Tokens, palettes, `ThemeProvider` |
| Server | `server/` | HTTP, provider adapters, routing, budgets |

Pure logic (scheduling, grading, planners, inference, matching, Lab engines,
geometry) is kept in plain functions so tests call it directly.

## Reading and writing data

```
Screen ──reads──▶ useQuery(fetcher, tables, deps) ──▶ repository ──▶ SQLite
   │                        ▲
   └──writes──▶ mutate(tables, write) ── bumps those table versions ─┘
```

- `useQuery` ([src/hooks](src/hooks)) re-runs its fetcher when any table it
  names changes. There is no separate cache to keep in sync.
- `mutate([...tables], write)` ([src/stores/dataStore.ts](src/stores/dataStore.ts))
  runs the write and bumps exactly the tables it touched. Every table a screen
  reads is a `Table` key there.
- Zustand holds settings (persisted to the `settings` table), the running focus
  session (persisted so it survives restarts), the smart-session plan, ink tool
  settings and overlays (confirm dialogs, toasts).
- Time comes from one shared clock (`useNow()`), so rendering stays pure.
- Forms load first and mount with initial values, so background refreshes never
  overwrite what is being typed. Unsaved changes ask before closing.

## Database

`src/database/client.ts` opens SQLite, turns on foreign keys and WAL, and runs
the migrations. Each migration is append-only and runs once; the version is
`PRAGMA user_version`. A failing migration rolls back and keeps the previous
version, and a database newer than the app is refused. Ids are time-ordered
text, timestamps are epoch milliseconds.

| Migration | Adds |
| --- | --- |
| 001 initial | Settings, semesters, courses, class times, topics, assignments, exams, calendar events, notebooks, pages, strokes, page elements, documents, bookmarks, PDF annotations, flashcards, practice exams, attempts, study sessions, tutor conversations |
| 002 ink annotations | Binary ink storage for PDF annotations, PDF page text |
| 003 study AI | AI usage, study guides, FSRS state on cards, question topics |
| 004 calendar | Reminders, deleted occurrences, study-plan links |
| 005 notes library | Folders, tags, trash, PDF hashes |
| 006 learning | Concepts, typed concept edges, learning evidence, mistakes, mastery cache |
| 007 lab | Saved experiments and predictions |
| 009 progress | Quests, achievements, wallet ledger, inventory |
| 010 recall | Recall covers |
| 011 sources | Sources, chunks (with FTS5 where available), embeddings, page transcripts, context packs, retrieval log, jobs, suggestions |
| 012 exam center | Assessment blueprints, exam plans and topics, drill attempts, syllabus imports |
| 013 studio | Studio outputs and their questions |
| 014 notes extras | Page images, note links, page bookmarks, recently closed notes |
| 015 formulas | Formula and theorem library |
| 016 portfolio | Portfolio entries |
| 018 lessons | Lessons, lesson progress, blocks embedded on pages |
| 019 code snippets | Saved Code Lab snippets |
| 020 challenges | Daily challenges |
| 021 workspaces | Saved workspaces |
| 022 observations | Learner observations |

Version 8 and 17 are unused; the runner only requires versions to increase.

## Routing and screens

Routes live in `src/app` (the Expo SDK 58 default):

- `(tabs)/` holds the top-level destinations. On tablets they appear in a
  collapsible sidebar, on phones in a bottom bar plus a More sheet
  ([src/features/navigation](src/features/navigation)).
- `*-form.tsx` routes are create and edit sheets, presented as modals from the
  root `_layout.tsx`.
- `notebook/[id]`, `document/[id]`, `split`, `lab/*`, `lessons/*`, `connections`
  and others are full screens.
- Deep links carry state in the query string, for example
  `/connections?from=notebook:<id>`, `/tutor?c=<id>&draft=...`,
  `/split?workspace=<id>`.

Search doubles as a command palette (Ctrl/⌘+K in the browser build).

## Handwriting engine

```
gesture (UI thread) ──▶ live stroke shared value ──▶ Skia path every frame
        │ pen up
        ▼
InkController (JS) ──▶ SQLite (saved at once) ──▶ page picture re-recorded
```

- Pages are 1,000 units wide; ink is stored in those units, independent of zoom
  and density. PDF pages use the same space, which keeps annotations anchored.
- The outline (pressure-following width, round caps) is computed by the same
  worklet on the UI thread while writing and on the JS thread once committed,
  so a stroke does not change shape on lift.
- Committed strokes are recorded into one Skia picture per page, and only pages
  near the viewport are drawn.
- Undo is a list of "these strokes left, these arrived" operations.
- Strokes are stored as 5-byte points in BLOBs with bounding boxes for fast
  hit-testing. Code: [src/features/ink](src/features/ink).

## AI path

1. A feature builds the request: instructions (for the tutor,
   `tutorInstructions` in [src/features/tutor/prompts.ts](src/features/tutor/prompts.ts),
   versioned), the conversation, and any material the learner attached
   ([src/services/ai/material.ts](src/services/ai/material.ts)). A notice lists
   exactly what will be sent first.
2. [src/services/ai/client.ts](src/services/ai/client.ts) sends it to the
   learner's server with the device token (kept in `expo-secure-store`) and the
   routing preference: provider, model tier, privacy (`any` or `local-only`)
   and task kind.
3. The server routes by capability and budget, never falls back from Local
   only to the cloud, and streams the answer back as server-sent events, which
   [src/services/ai/sse.ts](src/services/ai/sse.ts) parses.
4. The app stores the answer, the provider and model that produced it, and
   token usage.

Attached material is wrapped and marked as untrusted data in the prompt;
citations must match real `[Title, page N]` markers.

## Sources, retrieval and background jobs

- **Sources** ([src/features/sources](src/features/sources)) are chunked text
  from PDFs, typed notes and, if allowed, AI readings of handwriting, each chunk
  with its page and character range.
- **Retrieval** uses FTS5 with bm25 on Android and a LIKE plus BM25 fallback
  where FTS5 is missing (the browser build). With an embedding provider,
  vectors are fused with keyword results (reciprocal rank fusion) and reranked.
  Small, stable scopes reuse a stored context pack instead.
- **Jobs** ([src/services/jobs](src/services/jobs)) persist in SQLite and run
  one at a time by priority, with one active job per dedupe key, retries,
  cancellation, progress, and deferral while no AI server is set up.

## Code Lab sandbox

JavaScript runs in a fresh Web Worker inside a hidden `react-native-webview`
(an `iframe sandbox="allow-scripts"` in the browser build). The page's CSP
blocks network and `eval`; the worker prelude removes `fetch`, XHR, WebSocket,
storage and nested workers. Runs have a time limit and an output cap; Stop and
timeouts terminate the worker, and a watchdog recreates the WebView if the page
stops answering. The WebView has no file access and cannot open windows or
navigate. Code: [src/features/code/sandbox](src/features/code/sandbox).

## Backup

A backup is one `.emerald` zip holding the database, imported PDFs and card
images, with a checksummed manifest
([src/services/backup](src/services/backup)). Restore validates everything,
saves the current data first so it can be undone, and swaps in only when the
whole backup checked out; an interrupted restore is rolled back on the next
start. The AI token is never included.

## Native modules

| Module | Purpose |
| --- | --- |
| `modules/emerald-pdf` | PDF page rendering and text (Kotlin PdfRenderer, Swift PDFKit) |
| `modules/emerald-stylus` | S Pen side-button and eraser state (Android) |

`android/` and `ios/` are generated by Expo prebuild and never edited by hand;
native settings live in `app.config.ts` and the config plugins in `plugins/`.

## Rules

- All SQL lives in repositories and takes values as parameters; only constant
  table and column names are interpolated.
- Repositories never import React; screens never run SQL.
- Nothing is deleted silently: destructive actions confirm, reversible ones
  offer Undo.
- No provider key, token or personal data in the app bundle or in backups.
- Every icon-only control has an accessibility label (enforced by
  `IconButton`'s required `label`).
- Work is written as it happens, and pending writes are flushed when the app is
  backgrounded.

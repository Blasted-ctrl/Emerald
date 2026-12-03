# Testing

How Emerald is checked, what the tests cover, and how to add to them.

## Commands

```bash
npm run typecheck   # tsc --noEmit, strict
npm run lint        # expo lint: ESLint with the React Compiler rules
npm test            # Jest, every file under tests/
npm run check       # all three; run before every commit
npx jest tests/perf # only the performance budgets
npx expo-doctor     # SDK and dependency health

cd server
npm test            # the AI server's own suite (node --test)
```

At the time of writing: 1,195 app tests in 110 suites, and 181 server tests in
40 suites, all passing.

## How the app tests work

- **Real SQL.** Repository and feature tests run the real migrations and
  queries against an in-memory database from Node's built-in `node:sqlite`
  ([tests/helpers/nodeDb.ts](tests/helpers/nodeDb.ts)). `createTestDb()` returns
  a migrated database that implements the same `SqlDatabase` contract the app
  uses, and exposes `.raw` for fast bulk seeding in a transaction.
- **Pure logic first.** Scheduling, grading, planners, inference, matching,
  geometry and the Lab engines are pure functions, so most tests call them
  directly with fixed timestamps (no `Date.now()`), which keeps them
  deterministic across time zones and daylight-saving changes.
- **Environment.** Most suites declare `@jest-environment node`. Component tests
  (`*.test.tsx`) use the `jest-expo` preset.
- **Native modules are mocked at the edge.** Common mocks:
  `@/database/client`, `@/stores/settingsStore`, `react-native-reanimated`,
  `@/services/documents`, `expo-router`, `lucide-react-native`,
  `react-native-safe-area-context`. Anything that imports the tutor prompts
  must mock `@/services/ai/material`, which pulls in Skia:

  ```ts
  jest.mock('@/services/ai/material', () => ({ CITATION_RULES: 'CITE-RULES' }));
  ```

## What is covered

| Folder | Covers |
| --- | --- |
| `database` | Migrations (every table created, idempotent, strictly increasing versions, rollback of a failing migration, refusing a newer schema, foreign keys, upgrading a populated v4 database), cascades and unfiling on course delete, notebooks, folders, trash, tags, de-duplication |
| `ink` | Point encoding, hit-testing, partial erase, lasso, outlines, paper geometry, viewport, undo history, PDF export placement |
| `rich` | Markdown and LaTeX: math extraction, currency, unfinished formulas while streaming, TeX to SVG |
| `ai` | Stream parser (events split at every byte), client failures (unreachable, bad token, rate limit, oversize, stalls, stop), tutor prompt and modes |
| `flashcards` | Queue order, daily new-card limit, review and exact undo, stats, cleaning AI cards |
| `practice` | Grading for every question type, partial credit, tolerance, attempts, overrides, weak topics |
| `calendar`, `focus`, `analytics` | Repeat rules, day-view layout, timer state machine, periods, streaks, goals, DST and midnight-spanning sessions |
| `backup` | Manifest validation, checksums, path remapping, CSV escaping, backup → restore → undo with simulated crashes, automatic backups |
| `knowledge`, `recall`, `stuck`, `drills`, `verify` | Learner model, concept graph, mistakes, recall covers, stuck diagnosis, drills, maths checking |
| `progress`, `challenges`, `dashboard` | XP caps, quests, achievements, wallet, challenges and campaigns, the next-step planner |
| `sources`, `ask`, `jobs` | Chunking, FTS5 and the LIKE fallback, hybrid retrieval, Ask Emerald, the job queue (priority, dedupe, retry, cancel) |
| `studio`, `lessons`, `examcenter`, `syllabus` | Studio outputs and audio, lesson schema and player, exam center, syllabus parsing |
| `lab` | Every simulation engine against known values, the visualisation schema, Prediction Lab |
| `code` | Sandbox page and prelude, the message protocol, sessions, cancellation and the watchdog, editing, highlighting, snippets |
| `notes`, `search`, `workspaces`, `portfolio`, `formulas` | Library, folders, tags, trash, links, search escaping, workspaces, portfolio, formula library |
| `personal`, `connections` | Preference rules, observation inference thresholds, what reaches the tutor; concept matching and connection loading |
| `theme` | Every text and accent pair in both themes meets its contrast ratio |
| `perf` | Performance budgets (below) |

The server suite runs against a fake OpenAI and a stubbed `fetch` for each
provider (streaming, JSON, errors, aborts), plus routing (Local only never
reaches the cloud), budgets, retries, authentication, limits and validation.

## Performance budgets

Measured in Node on a desktop CPU; a tablet is a few times slower, so budgets
leave room. Each test prints its timing.

| Test | Workload | Budget |
| --- | --- | --- |
| [ink.perf.test.ts](tests/perf/ink.perf.test.ts) | Outline 1,500 strokes (about 90,000 points) | < 400 ms |
| | Encode and decode the same page | < 200 ms |
| | One eraser move against every stroke | < 8 ms |
| [connections.perf.test.ts](tests/perf/connections.perf.test.ts) | Connections for a conversation on a 2.7 MB library (3,000 chunks, 300 concepts, 1,800 messages) | < 150 ms |

## Checking the UI

Screens are checked in the browser build at tablet size (`npm run web`), in
light and dark themes. `globalThis.__emeraldSeed()` in the browser console fills
an empty preview database with sample courses, notes and work
([src/dev/previewSeed.ts](src/dev/previewSeed.ts)). Things the browser cannot
show (pen input, native modules, notifications, the WebView sandbox) are listed
in [KNOWN_ISSUES.md](KNOWN_ISSUES.md).

## Writing a test

1. Put it under `tests/<area>/`, named `*.test.ts` (or `.tsx` for components).
2. Prefer a pure function or a repository call against `createTestDb()` over
   rendering a screen.
3. Pass times in explicitly; build dates with `new Date(y, m, d, h)` so they are
   local, like the app's.
4. A new migration is picked up by the migration tests automatically. If it
   reshapes existing data, add an upgrade test that starts from a populated
   database at the previous version (see `migration 005` in
   [notesLibrary.test.ts](tests/database/notesLibrary.test.ts)).
5. Run `npm run check` before committing.

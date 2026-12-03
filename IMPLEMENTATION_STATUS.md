# Emerald implementation status
This is the single backlog for all four Emerald directives:

| Directive | Covers |
|---|---|
| D1 | Initial implementation |
| D2 | Master directive |
| D3 | Advanced learning |
| D4 | Connected intelligence |

Overlapping requirements are merged into one row, and the row names every directive it comes from. Rows are in build order: D1 first, then the D2 milestones with the D3 and D4 work slotted in where it depends on them.

**Status codes**

| Code | Meaning |
|---|---|
| ✅ | Works end to end: real stored data, error and empty states, tests |
| 🟡 | Partly done. The note says what is missing |
| ⬜ | Not started |
| ⛔ | Blocked by hardware, credentials or permissions. The note names the blocker |

A row is never marked ✅ just because a screen exists.

**Test baseline:** run `npm run check` (typecheck, lint, Jest). The suite counts for each row are in the git history and in TESTING.md.

---

## D1 — Initial implementation

| # | Requirement | Status | Notes / limits |
|---|---|---|---|
| 1.1 | Expo/RN, TS strict, Router, Reanimated, RNGH, Skia, SQLite, FS, DocumentPicker, Zustand | ✅ | SDK 58 |
| 1.2 | Brand colours, light/dark/system, typography, compact controls, collapsible sidebar, safe areas, Lucide | ✅ | D2 palette applied in M1 (row 2.3) |
| 1.3 | Global search | ✅ | Extended to folders, tags, formulas and concepts in later milestones |
| 1.4 | Dashboard on real data | ✅ | |
| 1.5 | Courses: CRUD/archive, workspace tabs | ✅ | |
| 1.6 | Notebook ink: pressure, tool type, palm rejection, tools, erasers, undo, lasso, text, shapes, zoom, pages, templates, autosave, PDF export | ✅ | ⛔ Real S Pen latency and pressure need the tablet |
| 1.7 | Stylus hover cursor | ⛔ | Needs a hover-capable device to verify. Native hover events are not wired yet |
| 1.8 | PDF: import, lazy render, scroll, zoom, bookmarks, search, thumbnails, annotations, export, split | ✅ | Search does not highlight the match on the page |
| 1.9 | AI: streaming, history, stop/retry, usage, Markdown/LaTeX/code/tables, image analysis, citations, offline errors | ✅ | ⛔ Never run against real OpenAI (needs the user's key) |
| 1.10 | Exams: all question types, timed, grading, history, weak topics | ✅ | |
| 1.11 | Flashcards: FSRS, decks, images, maths, AI | ✅ | |
| 1.12 | Calendar, recurring events, reminders, AI study plans | ✅ | |
| 1.13 | Focus: Pomodoro, stopwatch, custom, timestamps, history | ✅ | |
| 1.14 | Analytics | ✅ | Readiness is not shown (no defined methodology yet, see 2.40) |
| 1.15 | Settings, backup/restore/export | ✅ | |
| 1.16 | Keyboard shortcuts | 🟡 | Ctrl/⌘+K search and commands, Ctrl/⌘+B sidebar (browser build). Android only sends key events to the focused view, so global shortcuts on the tablet need a native hook (not done) |
| 1.17 | EAS profiles, signed APK, docs | ✅ | 0.3.0-3 built. ⛔ Install on the tablet is for the user to do |

## D2 — Master directive

### M1 Foundation: docs, palette, navigation, icon, motion

| # | Requirement | Status | Notes |
|---|---|---|---|
| 2.1 | Docs: ARCHITECTURE, DESIGN_SYSTEM, LEARNING_ENGINE, AI_PROVIDER_GUIDE, RESEARCH, TESTING, KNOWN_ISSUES, CHANGELOG | 🟡 | RESEARCH.md done (63 verified references); the rest follow as their systems land |
| 2.2 | IA Home/Notes/Study/Lab/Knowledge/Profile + Settings; open straight into notes | 🟡 | Sidebar regrouped (Home, Notes, Documents · Study · You); "Open on Notes" setting. Lab, Knowledge, Profile join as they are built |# Emerald implementation status |
| 2.3 | Palette dark #101412/#191F1C, light #F7F9F7/white; custom accents; independent paper colours | ✅ | 5 accents (contrast-tested ≥4.5:1, tests/theme/contrast.test.ts); paper tones white/ivory/mint/grey |
| 2.4 | Original geometric faceted icon (SVG) + adaptive Android icon | ✅ | assets/brand/*.svg (emerald-cut gem, 8 crown facets + table); rendered PNGs; same mark in the sidebar |
| 2.5 | Reduced motion respected everywhere | ✅ | Reanimated animations follow the system setting by default; press scale and dashboard/flashcard entrances check it explicitly |

### M2 Daily-use notes

| # | Requirement | Status | Notes |
|---|---|---|---|
| 2.6 | Nested coloured folders with counts and breadcrumb | ✅ | Migration 5 (`folders`). Recursive counts exclude the trash; moves refuse cycles; create, rename, recolour, move, trash. Not yet looked at in the preview or on the tablet |
| 2.7 | All / recent / favourites / tags / search filters | ✅ | Notes library rail (chips on narrow screens); search filters the open view by title, PDF file name and tag. Global search skips the trash and finds folders |
| 2.8 | Grid/list views, density, sort | ✅ | Grid or list, comfortable or compact, sort by opened, edited, name or created; kept between launches |
| 2.9 | Bulk select: move, duplicate, rename, trash | ✅ | Long press or Select. Move, duplicate (notebooks), favourite, tags, trash; rename when one item is selected. In the trash: restore, delete permanently |
| 2.10 | Trash with restore and explicit permanent delete | ✅ | Every user delete moves to the trash with Undo. Folders go with their contents and come back together. Permanent delete only from the trash, behind a "cannot be undone" dialog; it removes the stored PDFs |
| 2.11 | Cached real thumbnails; virtualised lists for hundreds of notes | 🟡 | First-page ink thumbnails (LRU cache keyed by page change) and rendered PDF first pages (disk page cache); FlashList. Not profiled with hundreds of notes on the tablet |
| 2.12 | Bulk PDF/image import with hash deduplication | 🟡 | Multi-file PDF import from Notes into the open folder; SHA-256 of the original, duplicates skipped with an offer to open (or restore) the stored copy; older imports hashed lazily by size. Image import not done |
| 2.13 | Images on notebook pages | ⬜ | |
| 2.14 | Lasso rotate and duplicate; pen presets | 🟡 | Move, resize and recolour exist |
| 2.15 | Ask Emerald on a selection, page, notebook or folder, shown in a separate suggestion layer that never overwrites ink | 🟡 | Ask panel in the notebook editor (header button, and a lasso action beside "Cover for recall practice"); folder scope from the notes library folder menu (`/ask`). Eleven actions (explain, check, LaTeX, practice, graph, diagram, study guide, exam, misconceptions, prerequisites, own question). Answers stream into the `suggestions` table and a numbered outline layer over the page; cited sources are chips that open the document or notebook page. Jest covers material assembly, numbering, anchors, citation mapping and that suggestions never touch strokes or page elements. Not yet run on a device or against a real model. Graphs and diagrams are described in text, not drawn. PDF documents have no Ask entry yet (they are reachable as cited and related material) |
| 2.16 | Optional live assistance, off by default, debounced | 🟡 | Off by default; opt-in in Settings with pause (4/8/15 s) and hourly limit (6/12/30). Checks only finished segments (new strokes after a pause), dedupes, cancels a check when more ink arrives, stays silent when nothing is wrong, and sends nothing when the server is not connected or Local only has no local model. Scheduler and gate are unit tested; never run on a device or against a real model. Battery and metered-network limits are not applied (no battery or network module installed) |
| 2.17 | Native MotionEvent historical samples, GPU ink | 🟡 | RNGH provides the samples. ⛔ Latency must be measured on the device |

### M3 AI, providers, RAG

| # | Requirement | Status | Notes |
|---|---|---|---|
| 2.18 | Versioned tutor system prompt (D2 text plus D4 expansion) | ✅ | TUTOR_PROMPT_VERSION 2.0.0 in src/features/tutor/prompts.ts; tests/ai/prompts.test.ts |
| 2.19 | 12 tutor modes, including applied-scenario partial-credit rubric | 🟡 | 20 modes (the original 8 plus 12) with rules, labels, hints and placeholders, grouped Learn/Practice/Check/Create; applied rubric 2/3/2/3/2 + 2 bonus; tested. The grouped picker has not been checked on the emulator yet |
| 2.20 | Modular providers: OpenAI, Anthropic, Gemini, OpenRouter, Ollama on the companion server | 🟡 | ⛔ Live calls need the user's keys. All five adapters are built (server/src/providers) and tested with stubbed fetch: stream, JSON, errors, abort, retries |
| 2.21 | Routing by capability, manual override, active model shown, budgets, no privacy-violating fallback | 🟡 | Pure route() with tests (Local only never falls back to the cloud), daily token budget, start event with provider and model, Settings → AI provider/model/privacy and last answer, model shown under tutor answers. The settings UI has not been checked on the emulator yet |
| 2.22 | Companion pairing, authentication and rate limits; Tailscale evaluated | 🟡 | Token auth and rate limits exist; Tailscale evaluated in AI_PROVIDER_GUIDE.md. Pairing UX is missing |
| 2.23 | Sources: chunks, FTS lexical search, embeddings, hybrid retrieval, reranking, citations, provenance | 🟡 | Migration 11. PDF text, typed notes and (opt-in) AI readings of handwriting are chunked per page with headings and character ranges. Keyword search uses SQLite FTS5 with bm25 on Android (expo-sqlite builds with FTS5) and falls back to LIKE plus BM25 in JS where FTS5 is missing (web build); both are tested in Node. Optional semantic search: vectors from the server's new `POST /v1/embed` (OpenAI, Gemini, or Ollama with `OLLAMA_EMBEDDING_MODEL`), stored in SQLite, fused with keyword results (reciprocal rank fusion) and reranked. Citations are numbered by page and map back to openable pages; AI readings are marked as less reliable. Embeddings were tested with mocked providers only. Scanned PDFs without a text layer are not read (no OCR) |
| 2.24 | Context caching versus RAG policy, invalidation, metrics | 🟡 | Small, stable scopes reuse a stored context pack (keyed by content hashes, invalid as soon as anything changes); small changing scopes are sent whole; large ones use retrieval within a token budget. Each request is logged (strategy, cache hit, keyword mode, semantic use, tokens, time) and summarised in Settings. Provider-side prompt caching is not used yet |
| 2.25 | Background job queue: priority, dedupe, retry, cancel, progress | 🟡 | Jobs persist in SQLite: priority order, one active job per dedupe key, retry with exponential backoff, deferral without using an attempt (AI server not reachable or not allowed), cancel (aborts a running job), progress, recovery after a restart. Runs indexing, PDF text extraction, embeddings and handwriting reading; started at app launch with a sweep every 5 minutes and after library changes. Queue and runner are tested with real SQL in Node; the app-level wiring has not been run on a device. Job list with cancel and retry in Settings |
| 2.26 | Prompt-injection defences for untrusted source text | ✅ | Material is wrapped as data, and an explicit untrusted-material rule is in every tutor prompt (tested for every mode) |

### M4 Lab and sandbox

| # | Requirement | Status | Notes |
|---|---|---|---|
| 2.27 | Versioned, validated visualisation schema and trusted renderers | ⬜ | |
| 2.28 | Plots: 2D function, parametric, polar, with sliders | ⬜ | |
| 2.29 | Vector fields, phase portraits, ODE solver | ⬜ | |
| 2.30 | Matrices and transformations, eigenvectors | ⬜ | |
| 2.31 | Engineering: mass-spring-damper, RC/RL/RLC, signals, logic gates, truth tables, flip-flops, counters, FSMs | ⬜ | |
| 2.32 | CS: arrays, stacks, queues, linked lists, trees, graphs, hashes, sorting and searching, recursion, DP, LRU | ⬜ | |
| 2.33 | Play / pause / step / back / reset / speed controls | ⬜ | |
| 2.34 | Code editor and isolated execution with limits and cancellation | ⬜ | Runs in a sandbox, never AI code on the host |
| 2.35 | Embeddable blocks in notes | ⬜ | |
| 2.36 | Manim companion (optional) | ⛔ | Needs Python and Manim on the PC; documented only |

### M5 Learner model and mastery

| # | Requirement | Status | Notes |
|---|---|---|---|
| 2.37 | Concepts, typed edges, evidence, mastery tables | ⬜ | |
| 2.38 | Interpretable model (BKT-style) with uncertainty; unassessed is not the same as weak | ⬜ | |
| 2.39 | Error taxonomy and user correction | ⬜ | |
| 2.40 | Seven mastery levels, Unexplored to Mastered; mastery needs transfer plus retention | ⬜ | |
| 2.41 | Knowledge graph view: zoom, pan, filter, node detail | ⬜ | |
| 2.42 | Assessment types: explain, derive, spot the error, predict, and others; editable blueprints | 🟡 | Existing question types only |
| 2.43 | Readiness with uncertainty, no guaranteed grades | ⬜ | |
| 2.44 | Inspect, edit, export and delete learning data | ⬜ | |

### M6 Progression

| # | Requirement | Status | Notes |
|---|---|---|---|
| 2.45 | XP (engagement) / mastery (ability) / currency (cosmetics) / rank (milestones) separate; anti-farming caps | ✅ | XP recomputed from sessions, reviews, attempts with daily caps (240 min, 120 reviews, 3 attempts); Facets only from quests/achievements; tests/progress |
| 2.46 | Ranks Seed→Luminary with original vector emblems | ✅ | Procedural cut-gem emblems, facet count grows with rank |
| 2.47 | Profile: avatar, banner, title, emblem, accent, achievements | ✅ | Monogram avatar + frames, 7 banners, titles from ranks/major achievements, subjects by course |
| 2.48 | Shop of earned cosmetics; no real money, no loot boxes | ✅ | Fixed prices, always available, Facets only |
| 2.49 | Daily/weekly quests, editable, dismissible, no break punishment | ✅ | Suggested from real material and recent habit; lowering a target lowers its reward; dismiss/restore |
| 2.50 | Configurable Home: greeting, objectives, next challenge, quests | 🟡 | Dashboard exists |
| 2.51 | Rewards after a focus session | ✅ | Stop toast shows XP gained (after caps); quest/achievement toasts app-wide |

### M7 Refinement

| # | Requirement | Status | Notes |
|---|---|---|---|
| 2.52 | Security review, accessibility pass, performance profiles, offline and lifecycle checks | 🟡 | |

## D3 — Advanced learning

| # | Requirement | Status | Notes |
|---|---|---|---|
| 3.1 | COMPETITIVE_ANALYSIS.md | ✅ | 21 apps; synthesis table mapped to backlog rows; product facts web-checked |
| 3.2 | Studio: source-linked guides, formula sheets, glossaries, FAQs, mind maps, comparisons; settings; cached; regenerate | 🟡 | Study guides exist |
| 3.3 | Audio lessons and podcasts: scripts first, then TTS playback with chapters, speed, transcript | ⬜ | Device TTS. Remote TTS needs a key |
| 3.4 | Lecture Time Machine: recording indicator, timestamped ink, replay, tap ink to seek | ⬜ | ⛔ Microphone behaviour needs the device |
| 3.5 | Syllabus extraction, confirmed before anything is created, deduplicated | ⬜ | |
| 3.6 | Exam Command Center | 🟡 | Exam detail and study plans exist |
| 3.7 | Strategy recognition practice, tracked separately from execution | ⬜ | |
| 3.8 | Mathematical literacy drills | ⬜ | |
| 3.9 | Discovery mode (problem first) | ✅ | Tutor mode "Problem-first discovery" (2.19) |
| 3.10 | Prediction Lab: predict, simulate, compare, explain | ⬜ | Uses Lab engines |
| 3.11 | Mistake Journal: verified versus suspected, reassessment | ⬜ | |
| 3.12 | Why Am I Stuck: one diagnostic question at a time | ⬜ | |
| 3.13 | Recall Overlay on notes | ✅ | Lasso ink → Cover; practice mode hides covers, tap to reveal, rate Again–Easy (FSRS schedule per cover); due covers listed on Flashcards and open the notebook in practice at that page. Checked in the browser preview: create, cover, practise, reveal, rate, reload |
| 3.14 | Infinite canvas | ⬜ | |
| 3.15 | Bidirectional links and backlinks | ⬜ | |
| 3.16 | Lab expansion: Fourier, Taylor, convolution, op amps, filters, CPU and cache, memory | ⬜ | |
| 3.17 | Maths verification: equivalence, derivatives, solving, units | ⬜ | |
| 3.18 | Interactive lesson schema: save, resume, edit | ⬜ | |
| 3.19 | Portfolio | ⬜ | |
| 3.20 | Formula and theorem library | ⬜ | |
| 3.21 | Smart sessions of 5, 15, 30 or 60 minutes | ⬜ | |
| 3.22 | Confidence calibration | ⬜ | |
| 3.23–3.39 | Notes QoL: favourite pens, eyedropper, scribble erase, shape snap, ruler, laser, page bookmarks, outline, hyperlinks, multi-note tabs, recently closed, session restore, covers, stamps, version history, S Pen actions | ⬜ | Taken in small slices |
| 3.40 | Command palette + keyboard shortcuts | 🟡 | Search doubles as a command palette (create, import, focus, theme, sidebar, every destination). Formula/Ask Emerald/graph commands join as those land |
| 3.41 | Saved workspaces | ⬜ | |
| 3.42 | AI personalisation preferences; inspectable observations | ⬜ | |
| 3.43 | Prompt versioning and an evaluation suite | 🟡 | The tutor prompt is versioned and unit-tested; no evaluation suite yet |
| 3.44 | Daily challenges, campaigns | ⬜ | With M6 |
| 3.45 | Scheduled and incremental backups, restore preview, Markdown and graph export | 🟡 | Manual full backup exists |
| 3.46 | Private sync between devices | ⬜ | Optional; large scope |

## D4 — Connected intelligence

| # | Requirement | Status | Notes |
|---|---|---|---|
| 4.1 | Typed edges with explanation, evidence, confidence and references | ⬜ | Shares tables with 2.37 |
| 4.2 | Explore connections from notes, tutor, assessments and simulations | ⬜ | |
| 4.3 | Concept Translator (representations) | ⬜ | |
| 4.4 | Bridge Builder | ✅ | Tutor mode: shared structure, where the analogy breaks, a transfer question |
| 4.5 | Build It projects with milestones, hints and tests | ⬜ | |
| 4.6 | Reverse Engineering, What If, Concept DNA | ⬜ | |
| 4.7 | Interactive audio: pause and ask the tutor about the current segment | ⬜ | With 3.3 |
| 4.8 | Invent It Yourself, with history labelled as documented or hypothetical | ✅ | Tutor mode; documented history versus plausible reconstruction is labelled |
| 4.9 | Tutor prompt expansion | ✅ | With 2.18 |

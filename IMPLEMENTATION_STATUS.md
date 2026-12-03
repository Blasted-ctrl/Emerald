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
| 2.2 | IA Home/Notes/Study/Lab/Knowledge/Profile + Settings; open straight into notes | ✅ | Sidebar: Home, Notes · Study · Explore (Knowledge, Lab) · You (Profile, Analytics) · Settings; Documents folded into Notes; "Open on Notes" setting. Fits a landscape tablet (800 pt) |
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
| 2.13 | Images on notebook pages | 🟡 | Header "Insert image" opens photos, camera or files (expo-image-picker / expo-document-picker). The image is decoded with Skia, scaled to at most 2400 px, saved under `notebook-images/` (JPEG/PNG), stored in `page_images` (migration 14) and placed at the view centre, already selected. Images are drawn into the cached page pictures under the ink. Lasso move, resize, rotate, duplicate and delete all work, with undo. Images are copied on page/notebook duplicate, embedded (rotated) in the notebook PDF, included in full and automatic backups (`notebook-images` is a known folder), and unused files are removed at start-up. Persistence, backup round-trip and PDF placement are unit-tested. ⛔ Not run on a device in this milestone: picker, camera permission and drawing need a tablet check |
| 2.14 | Lasso rotate and duplicate; pen presets | 🟡 | Rotate knob above the selection: strokes rotate exactly, images keep their rotation, text moves but stays upright. Angle snaps to 15° steps within 2°. Toolbar adds a quarter turn, Duplicate (offset copy, selected) and Link. Pen presets: up to 8 saved pens (tool, colour, width) as chips in the toolbar; tap applies, long-press removes with Undo. Rotation maths is unit-tested. ⛔ The rotate knob and its hit area need checking with the S Pen and a finger |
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
| 2.27 | Versioned, validated visualisation schema and trusted renderers | ✅ | Schema v1, 13 types, hand-written validator (ranges, NaN, sample and work limits, undeclared variables); only ExperimentView's closed switch draws |
| 2.28 | Plots: 2D function, parametric, polar, with sliders | ✅ | Function explorer (4 curves, derivative, Simpson area, seeded equivalence check), parametric, polar. Checked in the browser preview |
| 2.29 | Vector fields, phase portraits, ODE solver | ✅ | RK4 trajectories, fixed-point classification, slope field with exact solution and error readout |
| 2.30 | Matrices and transformations, eigenvectors | ✅ | 2×2 grid transform, eigenvectors (real, repeated, complex), determinant |
| 2.31 | Engineering: mass-spring-damper, RC/RL/RLC, signals, logic gates, truth tables, flip-flops, counters, FSMs | ✅ | Signals added: Lab → Sampling and aliasing (one or two sine tones, sample rate slider, samples, sinc reconstruction from the samples, spectrum of 2 s of samples with the fs/2 fold and the true tones marked; prediction: where tone 1 appears). Engine tested against alias closed forms (7 Hz at 10 Hz → 3 Hz), DFT peak bins and amplitudes, a tone at fs/2 vanishing and the reconstruction. MSD checked in the browser preview; the sampling screen has only been rendered in a Jest smoke test, not in the preview or on the tablet |
| 2.32 | CS: arrays, stacks, queues, linked lists, trees, graphs, hashes, sorting and searching, recursion, DP, LRU | ✅ | Sorting, searching, stack, queue, linked list, BST, LRU, plus (new) graph search (BFS, recursive DFS, Dijkstra; editable edges, directed or not), hash tables (k mod m with chaining, linear or quadratic probing, tombstones), recursion and the call stack (factorial, Fibonacci with or without a memo, fast powers, Towers of Hanoi; call tree and live frames) and dynamic programming (LCS and 0/1 knapsack tables with traceback), each stepped with the shared player and with a Prediction Lab question. Engines tested in tests/lab/graph-hash-dp.test.ts: Dijkstra against Bellman-Ford on 40 seeded graphs, Fibonacci calls 2F(n+1) − 1, memoised 2n − 1, Hanoi 2^n − 1 legal moves, LCS and knapsack against brute force. The four new screens have only been rendered in a Jest smoke test, not in the preview or on the tablet |
| 2.33 | Play / pause / step / back / reset / speed controls | ✅ | Step player shared by algorithms, logic and simulations |
| 2.34 | Code editor and isolated execution with limits and cancellation | ⬜ | Runs in a sandbox, never AI code on the host |
| 2.35 | Embeddable blocks in notes | ⬜ | |
| 2.36 | Manim companion (optional) | ⛔ | Needs Python and Manim on the PC; documented only |

### M5 Learner model and mastery

| # | Requirement | Status | Notes |
|---|---|---|---|
| 2.37 | Concepts, typed edges, evidence, mastery tables | ✅ | Migration 6; flashcard reviews and graded exam answers record evidence in the same transaction; backfill from history |
| 2.38 | Interpretable model (BKT-style) with uncertainty; unassessed is not the same as weak | ✅ | BKT with help/hint-adjusted guess and difficulty-adjusted slip, Beta uncertainty with 90-day decay; null estimate without evidence |
| 2.39 | Error taxonomy and user correction | ✅ | Mistake journal: error type, suspected vs verified, cause, sources |
| 2.40 | Seven mastery levels, Unexplored to Mastered; mastery needs transfer plus retention | ✅ | Rules in LEARNING_ENGINE.md; Mastered needs independent transfer plus a success 7+ days later |
| 2.41 | Knowledge graph view: zoom, pan, filter, node detail | ✅ | Seeded layout normalised for readable spacing; level filters, edge legend toggles, side-panel detail. Checked in the browser preview |
| 2.42 | Assessment types: explain, derive, spot the error, predict, and others; editable blueprints | ✅ | Migration 12 (`questions.assessment`, `practice_exams.blueprint`, `assessment_blueprints`). 14 assessment types, separate from the answer format; each maps to an evidence kind (choose a method → strategy, unfamiliar → transfer, explain → explanation…). Tagged in the question editor; blueprint list and editor with three templates and validation (the format must fit the type, at most 40 questions); AI generation follows a chosen blueprint, orders and trims to it, and the exam keeps a snapshot; exam detail shows the mix and blueprint coverage. Generation with a blueprint not yet run against a live AI server; screens checked in the browser preview, not yet on the tablet |
| 2.43 | Readiness with uncertainty, no guaranteed grades | ✅ | Exam Command Center readiness: importance-weighted range from per-concept 90% intervals (BKT estimate ± uncertainty; unassessed concepts count as 0–100%), confidence label, coverage, and the missing evidence per concept (none, only with help, no application, older than 21 days, no transfer on high-importance concepts, topics without a concept). The wording never mentions a grade. Checked in the browser preview; not yet on the tablet |
| 2.44 | Inspect, edit, export and delete learning data | ✅ | Evidence timeline with delete, JSON export, per-concept and full clear with confirmation |

### M6 Progression

| # | Requirement | Status | Notes |
|---|---|---|---|
| 2.45 | XP (engagement) / mastery (ability) / currency (cosmetics) / rank (milestones) separate; anti-farming caps | ✅ | XP recomputed from sessions, reviews, attempts with daily caps (240 min, 120 reviews, 3 attempts); Facets only from quests/achievements; tests/progress |
| 2.46 | Ranks Seed→Luminary with original vector emblems | ✅ | Procedural cut-gem emblems, facet count grows with rank |
| 2.47 | Profile: avatar, banner, title, emblem, accent, achievements | ✅ | Monogram avatar + frames, 7 banners, titles from ranks/major achievements, subjects by course |
| 2.48 | Shop of earned cosmetics; no real money, no loot boxes | ✅ | Fixed prices, always available, Facets only |
| 2.49 | Daily/weekly quests, editable, dismissible, no break punishment | ✅ | Suggested from real material and recent habit; lowering a target lowers its reward; dismiss/restore |
| 2.50 | Configurable Home: greeting, objectives, next challenge, quests | ✅ | Next step card picks one suggestion from stored records (due mistake reassessments, due flashcards and recall covers, exams within 14 days, weakest concept with its next challenge or weak prerequisite), each with the reason it was chosen, plus today's quests with progress. Planner is pure and tested (tests/dashboard). Section order is fixed, not user-configurable |
| 2.51 | Rewards after a focus session | ✅ | Stop toast shows XP gained (after caps); quest/achievement toasts app-wide |

### M7 Refinement

| # | Requirement | Status | Notes |
|---|---|---|---|
| 2.52 | Security review, accessibility pass, performance profiles, offline and lifecycle checks | 🟡 | |

## D3 — Advanced learning

| # | Requirement | Status | Notes |
|---|---|---|---|
| 3.1 | COMPETITIVE_ANALYSIS.md | ✅ | 21 apps; synthesis table mapped to backlog rows; product facts web-checked |
| 3.2 | Studio: source-linked guides, formula sheets, glossaries, FAQs, mind maps, comparisons; settings; cached; regenerate | 🟡 | Tutor → Studio (also the command palette; no new sidebar entry). Six revision kinds from PDFs, notebook pages or a topic, with level, length, emphasis, rigor and prior-knowledge settings. Strict JSON schemas and hand-written validators (citations kept only for pages actually sent, LaTeX cleaned, mind map rebuilt as a tree). Stored in SQLite (migration 13) with an inputs hash (notebook page edits change it) and prompt version: same inputs open the saved copy, stale copies show a banner, regenerate keeps one undo. Search, filters; older tutor study guides listed alongside. Validators, cache keys and repository tested. ⛔ Never run against a live provider. Not checked on the emulator or tablet |
| 3.3 | Audio lessons and podcasts: scripts first, then TTS playback with chapters, speed, transcript | 🟡 | Six formats (lecture, discussion, review, exam prep, guided problem, refresher); cited, chaptered script validated first, then played with expo-speech: chapters, 0.75–1.75× speed, seek, bookmarks, checkpoint pauses, transcript with tap-to-seek, position saved. Times are word-count estimates; Android cannot pause speech, so resume restarts the current sentence. Script chaptering and timeline tested. ⛔ Needs a new development build (expo-speech); voices, playback and background behaviour unverified on the tablet. Remote TTS not done |
| 3.4 | Lecture Time Machine: recording indicator, timestamped ink, replay, tap ink to seek | ⬜ | ⛔ Microphone behaviour needs the device |
| 3.5 | Syllabus extraction, confirmed before anything is created, deduplicated | ✅ | Sources: imported PDF text, pasted text, or by hand. Read with the AI server (`planning` task, usage logged as Syllabus import) or offline with a pattern reader. Everything is validated, then reviewed: course matched by code or name; topics, exams (date or weight changes shown and applied as updates), deadlines, class times and opt-in objectives are ticked or unticked; exam rules become exam requirements. One transaction re-checks duplicates; the import is recorded (migration 12 `syllabus_imports`). AI extraction not yet run against a live server; the offline reader only finds common patterns; screens not yet looked at in the preview or on the tablet |
| 3.6 | Exam Command Center | ✅ | Opens from every exam row. Countdown, readiness range, requirements (syllabus or professor, migration 12 `exam_plans`) kept apart from Emerald recommendations, priorities with reasons, importance × strength matrix, next challenges, final-revision steps in the last 3 days, scope and importance per topic (`exam_topics`), study plan sessions, practice exam history, open mistakes, objectives (introduced, practised, assessed, mastered), source documents, syllabus books and office hours. Checked in the browser preview; not yet on the tablet |
| 3.7 | Strategy recognition practice, tracked separately from execution | ✅ | Drills → Choose a method: 7 families, about 54 offline items with deciding cues. The student picks a method and gives a reason, then self-checks the reason; full credit needs a reason that names the deciding feature. Attempts are stored (migration 12 `drill_attempts`) and add `strategy` evidence to a chosen or name-matched concept; choosing versus doing (strategy vs procedure evidence) is shown per concept. Drills list checked in the browser preview; sessions not yet on the tablet |
| 3.8 | Mathematical literacy drills | ✅ | Drills → Maths literacy, fully offline: notation, words to symbols, units, equivalent forms, operators, estimation (credit within a factor) and generated graph-reading items drawn with SVG. Answers accept fractions, commas and 3 × 10^8. Results add `interpretation` evidence when a concept matches. The built-in banks are small (a handful to tens of items per category; graph items are generated); screens not yet looked at in the preview or on the tablet |
| 3.9 | Discovery mode (problem first) | ✅ | Tutor mode "Problem-first discovery" (2.19) |
| 3.10 | Prediction Lab: predict, simulate, compare, explain | ✅ | Reasoned prediction required, graded by the same engines, explain misses; saved runs and side-by-side compare |
| 3.11 | Mistake Journal: verified versus suspected, reassessment | ✅ | Resolves only after a later independent, hint-free success on or after the reassessment date |
| 3.12 | Why Am I Stuck: one diagnostic question at a time | ✅ | Offline diagnosis (works without AI keys): up to 9 questions in working order (comprehension, notation, goal, prerequisite, strategy, representation, calculation, interpretation, transfer), stopping at the first obstacle; "Not sure" counts as the gap. Names the obstacle with ordered next actions, a link where the app can help, and a prefilled mistake-journal entry. From Focus (running timer) and the command palette. The AI tutor also has a why_stuck mode. Tested in tests/stuck |
| 3.13 | Recall Overlay on notes | ✅ | Lasso ink → Cover; practice mode hides covers, tap to reveal, rate Again–Easy (FSRS schedule per cover); due covers listed on Flashcards and open the notebook in practice at that page. Checked in the browser preview: create, cover, practise, reveal, rate, reload |
| 3.14 | Infinite canvas | ⬜ | Not built. Plan in docs/infinite-canvas-plan.md: canvas = one unbounded page, tiled pictures, viewport bookmarks, tiled PDF export |
| 3.15 | Bidirectional links and backlinks | 🟡 | `note_links` (migration 14) from a lasso region or a whole page to a notebook, a page, a PDF (at a page) or a web/mailto address. Addresses are validated; `javascript:` and `file:` are refused. Links show as badges on the page; tapping one opens the target (the same notebook scrolls). The page panel's Links dialog lists outgoing links and "Linked from" backlinks, with open and remove. The PDF viewer lists "Linked from" under Marks. Deleting a target deletes its links (triggers). Repository queries are unit-tested. ⛔ Badge tap targets need a check on the tablet |
| 3.16 | Lab expansion: Fourier, Taylor, convolution, op amps, filters, CPU and cache, memory | ✅ | New Lab entries, all in schema v1 (15 new validated types, no migration; saved and compared like the rest), each with a Prediction Lab question graded by the same engine. **Maths:** Fourier series (square, sawtooth, triangle; partial sums, harmonic spectrum, Gibbs overshoot, power captured), Fourier transform (rectangle, Gaussian, exponential, tone burst; numerical |X(f)| against the closed form), Taylor series (sin, cos, exp, ln(1 + x), 1/(1 − x) about any centre; true error, Lagrange bound, radius of convergence), convolution (flip and slide with the overlap shaded, y(t) built as h slides). **Engineering:** op amps (inverting, non-inverting, follower, summing, difference; finite open-loop gain and rail clipping; schematic), RC and RLC filters (low, high, band-pass, notch; Bode magnitude and phase on a log-frequency axis, test-tone response, schematic). **Computer systems** (new Lab group): five-stage CPU pipeline (stalls, forwarding, taken branches, pipeline diagram), cache (direct-mapped to fully associative, LRU or FIFO, tag/index/offset, compulsory/conflict/capacity misses), virtual memory paging (address translation, FIFO/LRU/OPT, Belady's anomaly), heap allocation (first/next/best/worst fit, coalescing, fragmentation); the call stack is in the recursion experiment (2.32). Engines tested against closed forms and known results: square-wave b_n = 4A/(nπ), Gibbs peak 1.179A, Parseval, sinc and Gaussian transforms, Lagrange bound never exceeded on 1000 seeded points, rect * rect trapezoid and exp * exp, op-amp gains and Aβ/(1 + Aβ), RC −3.01 dB and ±45° at 1/(2πRC) (and an RK4 time-domain check), RLC f0, Q, f0/Q bandwidth and ±20/40 dB per decade, pipeline n + 4 cycles and hazard stalls, fully associative cache equal to the LRU engine, Belady's string (FIFO 9 and 10 faults, LRU 10, OPT 7). Tests in tests/lab/signals, analog, systems, expansion and renderers (every new screen rendered in normal, hidden and compact modes with Skia stubbed). Not yet looked at in the browser preview or on the tablet: layout, schematic label placement and plot density are unchecked |
| 3.17 | Maths verification: equivalence, derivatives, solving, units | ✅ | Check my maths (command palette, Formulas): equality at seeded sample points; a claimed derivative against a five-point numerical derivative; claimed solutions substituted, plus a scan with bisection that reports missed roots and ignores poles; SI dimensional analysis with prefixes, derived units, brackets and superscripts, giving the conversion factor. Numerical checks are labelled as evidence, not proof. Built on the Lab's safe expression parser (no eval). Tested in tests/verify |
| 3.18 | Interactive lesson schema: save, resume, edit | ⬜ | |
| 3.19 | Portfolio | ✅ | You → Portfolio (migration 16 `portfolio_entries`): kept work on a month-by-month timeline (hard solutions, derivations, simulations, projects, explanations, exams, breakthroughs, research, mastered topics), with pinning, kind and collection filters, course links and dates. Suggested tab lists milestones found in existing records (resolved mistakes, practice exams at 85% or more, concepts at Proficient or Mastered, achievements, saved Lab experiments); Keep opens a prefilled form and the source is not suggested again. Repository tested in tests/portfolio; timeline, suggestions and the keep form checked in the browser preview |
| 3.20 | Formula and theorem library | 🟡 | Explore → Formulas (migration 15): formulas, theorems, laws and definitions with name, LaTeX (live preview), purpose, variables with units, when it holds, derivation, example, common mistakes, sources, related entries (kept symmetric), course and concept links, starring, search (also in global search) and kind filters. Opt-in starter set of 13 checked standard results, labelled as needing a source. Self-check: hide the formula or its conditions, reveal, rate; linked concepts get self-check evidence. Copy LaTeX. Missing: inserting into a notebook page as ink or text, and tutor-generated derive/explain exercises |
| 3.21 | Smart sessions of 5, 15, 30 or 60 minutes | 🟡 | Focus → Smart session: a plan built from what is due (mistake reassessments, flashcards, covered notes, the weakest concept's adaptive next challenge which may be a prerequisite check, exam practice), filled in priority order, always adding up to the chosen length, 2 minutes of reflection from 15 minutes up. Manual override: skip any block and the plan refills. Runs as one focus block with a checklist that survives a restart. Tested in tests/focus/smartSession.test.ts. Missing: prediction, worked-example and conceptual-question blocks |
| 3.22 | Confidence calibration | 🟡 | Descriptive calibration (Brier, over/underconfidence, hint reliance) from confidence ratings on evidence; not yet asked for during practice |
| 3.23–3.39 | Notes QoL: favourite pens, eyedropper, scribble erase, shape snap, ruler, laser, page bookmarks, outline, hyperlinks, multi-note tabs, recently closed, session restore, covers, stamps, version history, S Pen actions | 🟡 | **Done:** favourite pens (see 2.14). Eyedropper tool picks the colour of the topmost stroke under the tap. Scribble to erase: three or more reversals over existing ink erases what the scribble covers; can be turned off in Settings. Hold to straighten: pausing at the end of a stroke snaps it to a line, rectangle, triangle, quad or ellipse, with a haptic tick; can be turned off in Settings. Ruler: a toggle in the toolbar; drag it with a finger, turn it by its end knobs (15° snaps), and the pen follows its edge. Laser pointer: a fading trail that is never saved. Page bookmarks with titles and an outline in the page panel. Hyperlinks (see 3.15). Recently closed: a strip in Notes → Recent reopens at the last page. Session restore: a notebook opened without a page reopens where it was closed. Recognisers are unit-tested (shapes, scribble, ruler snapping). ⛔ Scribble thresholds, hold timing (600 ms, 5-unit slop), ruler grip and laser feel need tuning with the S Pen on the tablet. **Not done:** multi-note tabs, stamps, version history, S Pen air actions. "Covers" is the recall cover (3.13) |
| 3.40 | Command palette + keyboard shortcuts | 🟡 | Search doubles as a command palette (create, import, focus, theme, sidebar, every destination). Formula/Ask Emerald/graph commands join as those land |
| 3.41 | Saved workspaces | ⬜ | |
| 3.42 | AI personalisation preferences; inspectable observations | ⬜ | |
| 3.43 | Prompt versioning and an evaluation suite | 🟡 | The tutor prompt is versioned and unit-tested; no evaluation suite yet |
| 3.44 | Daily challenges, campaigns | ⬜ | With M6 |
| 3.45 | Scheduled and incremental backups, restore preview, Markdown and graph export | 🟡 | **Automatic backups** (Settings → Backup): off, daily or weekly, keep 3, 5 or 10. They run about 20 s after start-up or after returning to the app when one is due. They are stored in `backups/auto/` as SHA-256-addressed blobs plus one manifest per snapshot, so unchanged files are stored once; the database is copied each time. Old snapshots and unused blobs are pruned. A snapshot can be restored through the normal restore (with its undo point) or shared as a regular `.emerald` file. **Restore preview** shows counts in the backup next to this device's, plus recent notebook, PDF and course titles read from the backup's database. **Export my data** adds `notes/` (one Markdown file per notebook: typed text in reading order, bookmarks as an outline and headings, pictures copied to `notes/assets/`, links and backlinks, stroke counts) and `graph/graph.json` + `graph.graphml` (note links plus concepts and their edges). Schedule rules, the incremental store, materialize and restore, preview, Markdown and graph output are unit-tested on the Node platform. ⛔ Not yet run on a device; no background task, so backups only happen while the app is opened |
| 3.46 | Private sync between devices | ⬜ | Optional; large scope |

## D4 — Connected intelligence

| # | Requirement | Status | Notes |
|---|---|---|---|
| 4.1 | Typed edges with explanation, evidence, confidence and references | ✅ | 10 edge types; vague explanations rejected; prerequisite cycles blocked; suggested/accepted status ready for AI suggestions |
| 4.2 | Explore connections from notes, tutor, assessments and simulations | ⬜ | |
| 4.3 | Concept Translator (representations) | 🟡 | Verbal, symbolic, graphical, numerical and analogy views with exactness and limits; forced representations are omitted with a reason; translation exercises. Graphs only through the Lab visualisation validator (no AI code is run). Opens from a Knowledge concept. Validator tested. ⛔ Never run against a live provider; not checked on a device |
| 4.4 | Bridge Builder | ✅ | Tutor mode: shared structure, where the analogy breaks, a transfer question |
| 4.5 | Build It projects with milestones, hints and tests | 🟡 | Milestones unlock in order; progressive hints; numeric (tolerance), exact and self-confirmed checks; reflection; completion can be recorded as Knowledge evidence. Long solution code is stripped by the validator. Milestone logic tested. Code is not run in the app; checks compare the learner's reported output. ⛔ Never run against a live provider; not checked on a device |
| 4.6 | Reverse Engineering, What If, Concept DNA | 🟡 | Reverse engineering: staged observe, answer, reveal, then principles. What if: predict before reveal, self-rated. Concept DNA: components as a checked DAG, compared with the learner model (unassessed is never called weak) into review, check and skip lists; quick checks record evidence; missing components can be added to Knowledge as suggested prerequisites. Lab links only to catalogue ids. Diagnosis and validators tested. ⛔ Never run against a live provider; not checked on a device |
| 4.7 | Interactive audio: pause and ask the tutor about the current segment | 🟡 | Ask pauses playback and streams a tutor answer grounded in the transcript around the current segment and the lesson's sources; questions are saved inline in the transcript, interrupted ones marked failed on restart. Clear notice when the AI server is not set up. ⛔ Never run against a live provider; device audio unverified |
| 4.8 | Invent It Yourself, with history labelled as documented or hypothetical | ✅ | Tutor mode; documented history versus plausible reconstruction is labelled |
| 4.9 | Tutor prompt expansion | ✅ | With 2.18 |

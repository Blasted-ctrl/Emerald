# Competitive analysis

This document looks at 21 apps a university engineering, computer science or maths student might use alongside or instead of Emerald. For each one it records what the app does well, where it gets in the way, what Emerald already covers, and which ideas are worth adapting. Row numbers such as 3.40 refer to [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md). The learning-science reasons behind several judgements are in [RESEARCH.md](RESEARCH.md).

## Scope and sources

- Product facts come from each vendor's own pages, app-store listings and release notes, checked in December 2026. Where only third-party sources were found, the entry says so. Prices are left out unless confirmed on an official page, because they vary by region and change often.
- Apps change quickly. Treat feature lists as a snapshot.
- Emerald is a private app for one student. "Opportunity" means what Emerald can do better for that student, not market share.

## Originality

Emerald copies no proprietary assets, names, icons, illustrations, sounds, mascots or screen layouts from any app below. Ideas are described in Emerald's own terms and built from Emerald's own design system ([DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) when written, row 2.1). Where an idea is common across many products (a command palette, backlinks, a graphing slider), Emerald implements the general idea, not any one vendor's version.

---

## Handwriting and notes

### Samsung Notes

- **Strengths:** Preinstalled on Galaxy devices and tuned for the S Pen. PDF annotation. Voice recordings synced to handwriting: tapping ink plays the audio from when it was written. Galaxy AI Note Assist adds summaries, formatting, translation and transcription on supported devices (One UI 6.1 or later; some features need a Samsung account and internet). Samsung documents a handwritten maths solver on recent One UI versions.
- **Why students use it:** It is already there and writes well with the pen.
- **UI notes:** Folder list, pen toolbar across the top, page or infinite layouts.
- **Friction:** Weak study tooling: no spaced review, no practice exams, no course structure. AI features depend on device model and Samsung account.
- **Emerald overlap:** Pressure-sensitive ink, papers, lasso, PDF annotation and export (1.6, 1.8).
- **Adopt:** Ink linked to an audio timeline; tap a stroke to hear that moment (3.4).
- **Avoid:** Tying features to a cloud account.
- **Opportunity:** Connect handwritten notes to recall, the learner model and exams.

### Goodnotes

- **Strengths:** Polished iPad handwriting and PDF markup. "Study Sets" turn notes into flashcards with spaced repetition. AI tools for typed text. Android, Windows and web versions left beta in 2023, though Goodnotes said they lacked parts of the iPad feature set.
- **Why students use it:** Reliable digital paper with good organisation and templates.
- **UI notes:** Library of notebook covers; document tabs; compact floating toolbar.
- **Friction:** Android version less complete than iPad. Study features are an add-on to note-taking, not a model of what the student knows.
- **Emerald overlap:** Notebooks, PDF annotation, flashcards (1.6, 1.8, 1.11).
- **Adopt:** Cards made directly from a note selection; covers and multi-note tabs (3.23–3.39).
- **Avoid:** Putting core note-taking behind a paywall.
- **Opportunity:** Feature parity on the Galaxy Tab S10, which is Emerald's main device.

### Notability

- **Strengths:** Audio recording synced to writing, with playback that replays notes as they were written. Time-stamped transcripts. A "Learn" feature generates summaries, quizzes and flashcards from notes (subscription).
- **Why students use it:** Lecture capture: record, write sparse notes, fill gaps later.
- **UI notes:** Single-pane note view with a recording bar.
- **Friction:** No Android version found (iPad, iPhone, Mac and web only). Transcripts and Learn need a subscription.
- **Emerald overlap:** Notebooks; AI cards and exams from material (1.11, 1.10).
- **Adopt:** Replay of ink in sync with lecture audio (3.4).
- **Avoid:** Auto-generated quizzes with no link to what the student has already mastered.
- **Opportunity:** Lecture Time Machine that feeds missed segments into review.

### Notion

- **Strengths:** Block-based pages, databases with multiple views, templates, Notion AI. Offline mode arrived in August 2025 (release 2.53); offline access is enabled per page and per device, and automatic offline downloads are on paid plans.
- **Why students use it:** Course hubs, assignment trackers and shared notes in one place.
- **UI notes:** Sidebar page tree, slash command menu, inline databases.
- **Friction:** Little support for handwriting; offline use arrived only in 2025 and is per page; the student must design their own system first.
- **Emerald overlap:** Courses, assignments, calendar, search (1.3, 1.5, 1.12).
- **Adopt:** A slash-style insert menu for note blocks; saved filtered views of notes (2.7, 2.8).
- **Avoid:** Asking the student to build their own system before studying.
- **Opportunity:** Opinionated, ready-made course structure that works offline from the start.

### Obsidian

- **Strengths:** Notes as local Markdown files. Backlinks, graph view, Canvas, a large plugin ecosystem. Free for personal and, since February 2025, work use; Sync is a paid add-on.
- **Why students use it:** Ownership of files and linking between ideas.
- **UI notes:** File tree, tabs and split panes, command palette.
- **Friction:** Handwriting needs plugins. Plugin setup becomes a project. The graph can look meaningful while teaching little.
- **Emerald overlap:** Local-first storage, Markdown export (1.15).
- **Adopt:** Backlinks (3.15); plain-file export of notes and graph (3.45); local-first as a stated principle.
- **Avoid:** A plugin system; a graph that is decorative.
- **Opportunity:** A knowledge graph whose links are typed, explained and tested (2.37, 4.1).

### Excalidraw

- **Strengths:** Open-source (MIT) whiteboard with a hand-drawn look, shape libraries, and real-time collaboration with end-to-end encryption.
- **Why students use it:** Quick diagrams for systems, data structures and proofs.
- **UI notes:** Minimal toolbar, infinite canvas, shapes that stay editable.
- **Friction:** Mouse-first; long-form notes do not fit well.
- **Emerald overlap:** Shapes and lasso in notebooks (1.6).
- **Adopt:** Shape snapping from rough strokes and reusable diagram stamps (3.23–3.39); infinite canvas (3.14).
- **Avoid:** Collaboration features Emerald does not need.
- **Opportunity:** Diagrams that sit inside course notes and can be linked to concepts.

## Sources and AI study tools

### NotebookLM

- **Strengths:** Answers grounded in uploaded sources with inline citations that jump to the passage. Audio Overviews (AI-hosted discussions, with an interactive mode). Mind maps, reports and study guides. Flashcards and quizzes added in September 2025. Free-tier daily limits apply.
- **Why students use it:** Asking questions of a large pile of readings and trusting where answers come from.
- **UI notes:** Three areas: sources, chat, generated outputs.
- **Friction:** Cloud only. No handwriting. No long-term model of what the student knows.
- **Emerald overlap:** Tutor with page citations from attached material, study guides (1.9, 3.2).
- **Adopt:** Retrieval over all course sources with passage-level citations and provenance (2.23); source-linked mind maps and glossaries (3.2); audio lessons that can be paused to ask a question (3.3, 4.7).
- **Avoid:** Generating more material than the student can review.
- **Opportunity:** The same source grounding, through the student's own companion server, feeding spaced review.

### RemNote

- **Strengths:** Flashcards written inside notes, so editing a note updates its cards. Default scheduler is a modified SM-2, with FSRS available. PDF annotation that suggests cards from highlights. Free plan includes unlimited notes and cards (per RemNote's own pages).
- **Why students use it:** One place for notes and spaced repetition.
- **UI notes:** Outliner with inline card syntax.
- **Friction:** Outliner model and card syntax take time to learn; handwriting is secondary.
- **Emerald overlap:** FSRS flashcards, AI cards from PDF pages (1.11).
- **Adopt:** Cards linked back to their source note or page, so editing the source flags the card (3.13).
- **Avoid:** Special syntax the student must memorise.
- **Opportunity:** Handwritten notes as the source of recall prompts.

### Anki

- **Strengths:** Mature, open-source flashcards. FSRS built in since version 23.10 (November 2023), with parameters fitted to the student's own reviews. AnkiDroid is free; the iOS app is paid.
- **Why students use it:** Dependable long-term retention, huge shared decks.
- **UI notes:** Deck list, one card at a time, four grade buttons.
- **Friction:** Many settings, dated look, card formatting by HTML templates.
- **Emerald overlap:** FSRS scheduling, four grades with interval previews, undo (1.11).
- **Adopt:** Fitting FSRS parameters to the student's history once enough reviews exist; a stated target retention.
- **Avoid:** Exposing every scheduler parameter in the main settings.
- **Opportunity:** FSRS with sensible defaults, maths rendering and links to notes.

### Quizlet

- **Strengths:** Fast set creation; several study modes from one set (Learn, Test, Match). Third-party sources report that AI features and offline study sit behind the Plus subscription and that the Q-Chat tutor was retired around mid-2025 (unverified on Quizlet's own pages).
- **Why students use it:** Speed and shared sets from classmates.
- **UI notes:** Large card, mode picker above it.
- **Friction:** Shared sets vary in accuracy; weak for maths and code; features shift between free and paid.
- **Emerald overlap:** Flashcards, practice exams with several question types (1.10, 1.11).
- **Adopt:** Several practice formats generated from one item bank (2.42).
- **Avoid:** Timed matching games that reward speed over recall.
- **Opportunity:** Formats suited to technical subjects: derive, predict, spot the error.

## Interactive learning

### Brilliant

- **Strengths:** Interactive, problem-first lessons in maths, science and computer science, built around manipulating a diagram or answering before being told. Subscription.
- **Why students use it:** Short lessons that build intuition.
- **UI notes:** One interaction per screen, immediate feedback.
- **Friction:** Fixed curriculum unrelated to the student's own course. Streak and league mechanics are described by third-party reviews (details unverified).
- **Emerald overlap:** Guide me and Quiz me tutor modes.
- **Adopt:** Lessons that ask before telling (3.9, 3.18); one interaction per step.
- **Avoid:** Leagues and streak pressure.
- **Opportunity:** Interactive lessons built from the student's own syllabus and lectures (3.5, 3.18).

### Khan Academy

- **Strengths:** Free, nonprofit, broad maths and science coverage. Skill levels run Attempted, Familiar, Proficient, Mastered; Mastered needs correct answers on a unit test or course challenge, and a poor exercise score can drop a skill back to Familiar. Course challenges sample a whole course. Khanmigo AI access depends on account type (teacher and district access documented; individual learner access unverified).
- **Why students use it:** Clear explanations and a visible mastery map.
- **UI notes:** Course pages with per-skill mastery bars.
- **Friction:** Content stops at early university level for many engineering topics.
- **Emerald overlap:** Weak-topic tracking from exams (1.10).
- **Adopt:** Mastery that needs evidence from mixed assessments and can go down after failures (2.40); course-wide challenge before an exam (3.6).
- **Avoid:** Mastery earned from one sitting.
- **Opportunity:** Mastery levels that also require delayed retention and transfer.

### Duolingo

- **Strengths:** Very short lessons, strong habit design, research on spaced review of words (half-life regression, Settles and Meeder, ACL 2016).
- **Why students use it:** Low effort to start each day.
- **UI notes:** Single path of lessons, mascot, celebratory feedback.
- **Friction:** Streaks with paid or earned "freezes"; leagues; from mid-2025 an "energy" system that drains on every question for free users, replacing hearts in a gradual rollout. Users and reviewers report feeling pressed to protect streaks rather than learn.
- **Emerald overlap:** Daily goals, focus sessions, study streak shown in Analytics (1.13, 1.14).
- **Adopt:** Very short sessions with a clear end (3.21).
- **Avoid:** Loss-framed streaks, purchasable streak protection, energy limits, leagues (2.49).
- **Opportunity:** Habit support where a missed day costs nothing.

### Sudoku.com

- **Strengths:** Candidate notes that update automatically as cells are filled; hints; an optional auto-check that shows mistakes after each move; a three-mistake limit that can be turned off in settings; daily challenges with trophies; seasonal events and tournaments.
- **Why students use it:** A calm break with satisfying feedback.
- **UI notes:** Large grid, number pad, undo, notes toggle, hint button.
- **Friction:** Ads and events compete for attention (unverified detail).
- **Emerald overlap:** Practice mode (check as you go) versus Simulation mode (1.10).
- **Adopt:** Student-chosen feedback timing; error limits off by default; an optional daily challenge with no penalty for skipping (3.44).
- **Avoid:** Events and trophies that pull the student back for their own sake.
- **Opportunity:** Problems that feel tidy and finishable, without the reward loop.

### Forest

- **Strengths:** A focus timer where a virtual tree grows while the student stays off the phone and withers if they leave early. Allow lists on iOS 16 and later. A partnership with Trees for the Future lets users plant a small number of real trees (Forest says up to five per user).
- **Why students use it:** A gentle, visible commitment device.
- **UI notes:** One large timer and illustration.
- **Friction:** A withered tree is a visible punishment for an interrupted session.
- **Emerald overlap:** Pomodoro and stopwatch, focus history (1.13).
- **Adopt:** A quiet visual record of completed focus (2.51).
- **Avoid:** Visible loss when a session is stopped early; a stopped session simply ends.
- **Opportunity:** Focus time linked to what was studied and its effect on recall.

## Maths, science and engineering tools

### Desmos

- **Strengths:** Free graphing calculator; free variables automatically get sliders; fast, clear rendering. The calculators are run by Desmos Studio PBC; the classroom platform went to Amplify in 2022.
- **Why students use it:** Seeing how a parameter changes a graph.
- **UI notes:** Expression list on the left, graph on the right.
- **Friction:** Not connected to notes or practice.
- **Emerald overlap:** None yet; Lab plots are planned (2.28).
- **Adopt:** Automatic sliders for free parameters; expression list beside the plot (2.28).
- **Avoid:** A general-purpose calculator scope; Emerald's plots serve specific concepts.
- **Opportunity:** Plots embedded in notes (2.35) and linked to predictions (3.10).

### GeoGebra

- **Strengths:** Dynamic geometry, algebra, CAS, statistics and 3D in one engine; apps for Android tablets; free for non-commercial use. Owned by Byju's since 2021.
- **Why students use it:** Linked representations: drag a point and the equation updates.
- **UI notes:** Algebra view beside a graphics view.
- **Friction:** Dense toolbars; many tools for a single task.
- **Emerald overlap:** None yet.
- **Adopt:** Linked views where changing one representation updates the others (4.3).
- **Avoid:** Toolbars with every tool visible at once.
- **Opportunity:** Fewer, concept-specific linked views.

### Wolfram|Alpha

- **Strengths:** Natural-language computation over maths, science and units. Step-by-step solutions and hints require a Pro plan; photo input is in a higher tier.
- **Why students use it:** Checking answers and working.
- **UI notes:** One input box, stacked result panels.
- **Friction:** Easy to copy steps without understanding them.
- **Emerald overlap:** Numeric grading with tolerance (1.10); Guide me hints.
- **Adopt:** Hints before steps; symbolic checks of equivalence, derivatives and units (3.17).
- **Avoid:** Full solutions as the default.
- **Opportunity:** Verification that checks the student's own line of working.

### Falstad circuit simulator (CircuitJS1)

- **Strengths:** Free browser circuit simulator, originally a Java applet by Paul Falstad, ported to JavaScript by Iain Sharp; source on GitHub (listed as GPL-2.0). Moving dots show current; colour shows voltage; built-in scopes.
- **Why students use it:** Seeing how a circuit behaves over time.
- **UI notes:** Schematic canvas with right-click menus; dense but fast.
- **Friction:** Mouse-first; few explanations.
- **Emerald overlap:** None yet; RC, RL and RLC circuits are planned (2.31).
- **Adopt:** Animated current and voltage colour; a scope trace beside the circuit (2.31, 3.16).
- **Avoid:** Free-form schematic editing before the guided cases work.
- **Opportunity:** Touch-first circuits with predict-then-run prompts.

### PhET Interactive Simulations

- **Strengths:** Free, open-source simulations from the University of Colorado Boulder, founded in 2002 by Carl Wieman. Built on published design research, including "implicit scaffolding": guiding exploration through which controls are offered, constraints and feedback, rather than written instructions.
- **Why students use it:** Concept-focused physics and chemistry models.
- **UI notes:** Few controls, large manipulable objects.
- **Friction:** Mostly school and early university level.
- **Emerald overlap:** Lab is planned (2.27–2.33).
- **Adopt:** Limit controls to those that matter; design simulations around a question; predict before running (3.10).
- **Avoid:** Simulations without a question.
- **Opportunity:** University-level models tied to the student's course.

## Developer tools

### VS Code

- **Strengths:** Command palette, rebindable shortcuts, tabs and split editors, quick file open, session restore, workspaces, a free and open-source core.
- **Why students use it:** Fast navigation by keyboard; everything reachable by name.
- **UI notes:** Activity bar, side panel, tabbed editors, status bar.
- **Friction:** Extension sprawl; settings depth.
- **Emerald overlap:** Global search (1.3); split view.
- **Adopt:** Command palette and shortcuts (3.40, 1.16); multi-note tabs, recently closed and session restore (3.23–3.39); saved workspaces (3.41); a sandboxed code runner (2.34).
- **Avoid:** Extension architecture.
- **Opportunity:** Keyboard-reachable study actions for when the tablet has a keyboard cover attached.

---

## Synthesis

Priority: **P1** next relevant milestone; **P2** after the core of that milestone works; **P3** optional.

| Feature idea | Source app(s) | Emerald row | Priority |
|---|---|---|---|
| Passage-level citations and provenance across all course sources | NotebookLM | 2.23 | P1 |
| Mastery that needs mixed, delayed evidence and can go down | Khan Academy | 2.40 | P1 |
| Automatic sliders for free parameters | Desmos | 2.28 | P1 |
| Animated current, voltage colour and scope trace | Falstad CircuitJS1 | 2.31 | P1 |
| Few controls built around one question | PhET | 2.27–2.33 | P1 |
| Predict before running a simulation | PhET, Brilliant | 3.10 | P1 |
| Habit support with no loss for a missed day | Duolingo (as a counter-example), Forest | 2.49, 2.51 | P1 |
| Command palette and keyboard shortcuts | VS Code, Obsidian | 3.40, 1.16 | P2 |
| Multi-note tabs, recently closed, session restore | VS Code, Goodnotes | 3.23–3.39 | P2 |
| Backlinks between notes | Obsidian | 3.15 | P2 |
| Markdown and graph export | Obsidian | 3.45 | P2 |
| Cards linked to their source note or page | RemNote, Goodnotes | 3.13 | P2 |
| FSRS parameters fitted to the student's history | Anki | 1.11 | P2 |
| Several practice formats from one item bank | Quizlet | 2.42 | P2 |
| Problem-first interactive lessons | Brilliant | 3.9, 3.18 | P2 |
| Short sessions with a clear end | Duolingo, Brilliant | 3.21 | P2 |
| Hints before steps; equivalence and unit checks | Wolfram\|Alpha | 3.17 | P2 |
| Source-linked mind maps, glossaries, formula sheets | NotebookLM | 3.2 | P2 |
| Course-wide challenge before an exam | Khan Academy | 3.6 | P2 |
| Ink linked to a lecture audio timeline | Samsung Notes, Notability | 3.4 | P2 |
| Saved filtered views of notes | Notion | 2.7, 2.8 | P3 |
| Linked representations that update together | GeoGebra | 4.3 | P3 |
| Audio lessons from sources that can be paused to ask | NotebookLM | 3.3, 4.7 | P3 |
| Shape snapping and reusable diagram stamps | Excalidraw | 3.23–3.39 | P3 |
| Infinite canvas | Excalidraw, Obsidian | 3.14 | P3 |
| Optional daily challenge, no penalty for skipping | Sudoku.com | 3.44 | P3 |
| Student-chosen feedback timing; error limits off | Sudoku.com | 1.10 (exists), 2.42 | P3 |
| Quiet record of completed focus sessions | Forest | 2.51 | P3 |
| Saved workspaces | VS Code | 3.41 | P3 |

### Patterns Emerald avoids

- Leagues, public rankings and social comparison.
- Streak resets, purchasable streak protection, energy or heart limits.
- Random rewards, loot boxes and timed offers.
- Paywalls on core study features (Emerald has none).
- Generated content with no route into review.
- Plugin systems and setup work before studying.

### Where Emerald is different

No single app above combines S Pen handwriting, the student's own lecture PDFs, a learner model with uncertainty, FSRS review, practice exams, engineering simulations and a source-grounded tutor on a private server. Emerald's advantage is the connections between these, all offline-first on the Galaxy Tab S10. Its main risk is breadth: each entry above does one thing well, so Emerald should finish one connection end to end before starting the next.

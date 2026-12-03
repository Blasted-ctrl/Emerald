# Changelog

Notable changes to Emerald, newest first. Versions follow `package.json`; the
Android version code is in `app.config.ts`. Dates are when the work landed on
`main`.

## 0.4.0 — 2026-12-03

Version code 4. It needs a new development build or APK, because it
adds native modules (`expo-clipboard`, `expo-speech`, `react-native-webview`).

### Learning
- Progression: XP with daily caps, ranks, quests, achievements and a profile.
- Learner model, knowledge graph (concepts, typed edges you accept or reject)
  and a mistake journal with error types and reassessment.
- Recall covers: hide parts of a page and practise recalling them.
- A next step on Home, chosen from stored records, with the reason it was chosen.
- Smart sessions of 5 to 60 minutes built from what is due; blocks can be
  skipped and are refilled from the next candidates.
- Formula and theorem library with self-checks.
- Offline "Why am I stuck" diagnosis.
- Check my maths: equality, derivatives, solutions and units.
- Exam Command Center, syllabus import, assessment blueprints and drills.
- Daily challenges and exam campaigns.
- Interactive lessons (save, resume, edit) and lesson blocks placed on notebook pages.
- Tutor preferences and learner observations you can read, edit, dismiss,
  export and delete; only the ones you keep reach the tutor.
- Connections: from a note, document, conversation, practice exam, Lab
  simulation or concept, see the concepts it touches, how they link, and your
  other work that uses them.

### AI
- Modular providers on the companion server (OpenAI, Anthropic, Gemini,
  OpenRouter, Ollama), routing by capability, monthly budgets, and a Local only
  mode that never reaches the cloud.
- Tutor prompt 2.0, then 2.1 with personalisation; twenty modes in four groups.
- Sources: chunked text from PDFs and typed notes, retrieval with citations,
  a background job queue, Ask Emerald on a selection, page, notebook or folder,
  and optional live assistance (off by default).
- Studio: revision outputs (guides, formula sheets, glossaries, FAQs, mind maps,
  comparisons), audio lessons with chapters and transcripts, and explore tools.

### Notes and workspace
- Notes library with folders, tags, trash and PDF de-duplication.
- Images, links and backlinks, page bookmarks and more tools in notebooks.
- Automatic daily or weekly backups.
- Search doubles as a command palette with keyboard shortcuts.
- Saved workspaces: templates, split layouts with a remembered divider, and quick tools.
- Portfolio with a timeline of kept work and milestones.

### Lab
- Deterministic simulation engines, a visualisation schema and Prediction Lab.
- Signals, filters, op amps, computer systems and the remaining algorithms.
- Code Lab: an editor with sandboxed JavaScript runs, time limits, Stop, and
  saved snippets.

### Quality
- The local APK build keeps going past Gradle warnings.
- New palette, five accent colours and a new icon.
- Research notes (`RESEARCH.md`) and a competitive analysis.
- Accessibility, security and performance pass: every pressable has a role and
  a name, decorative thumbnails are hidden from screen readers, Studio progress
  is written when the app is backgrounded, and a performance budget covers
  Connections on a large library.
- Developer docs: architecture, design system, learning engine, testing, known issues.

## 0.3.0 — 2026-12-03

- Backup, restore and data export.
- Analytics.
- Calendar month and day views, repeating events and reminders.
- Study plans before exams.
- Notes and a daily history for focus sessions.
- The browser preview renders Skia.
- Screens lay out by the width beside the sidebar.
- AI answers that stall are stopped; every server failure has a test.
- Semester dates and the current semester.
- Performance budget for the handwriting engine.

## 0.2.0 — 2026-12-01

- Emerald AI server (Node, no dependencies) holding the provider keys.
- AI tutor with streamed answers, attached material and citations.
- Native Markdown and LaTeX rendering.
- Flashcards with FSRS scheduling and AI-generated drafts.
- Practice exams with deterministic and AI grading and weak-topic tracking.
- Erasing with the S Pen side button.

## 0.1.0 — 2026-11-30

- Expo SDK 58 project with strict TypeScript and EAS profiles.
- SQLite schema, migrations and repositories.
- Design system, themes and adaptive navigation.
- Courses, assignments, exams, focus mode and the dashboard.
- Handwriting engine and notebooks.
- Native PDF rendering, PDF documents with annotations, split view and PDF export.
- Signed release APKs built locally on Windows.

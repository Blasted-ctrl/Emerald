# Known issues

What is known not to work, not yet built, or not yet verified. Each item says
what is affected and, where there is one, the workaround. The per-requirement
detail lives in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md); items
marked ⛔ there are blocked by hardware, credentials or permissions.

## Not yet verified on the tablet

Most work has been checked by the automated tests and in the browser preview at
tablet size. These need a session on the Galaxy Tab S10 with the S Pen:

| Area | What needs checking |
| --- | --- |
| Handwriting | Real pen latency and pressure, palm behaviour, MotionEvent historical samples |
| S Pen | The side-button eraser (built from Android's and Samsung's documented events; an emulator cannot press it). No hover cursor yet |
| Notes tools | Scribble-erase thresholds, the 600 ms hold and 5-unit slop, ruler grip, laser feel, the lasso rotate knob and its hit area, backlink badge tap targets |
| Images on pages | The photo picker, camera permission and drawing |
| Large libraries | Thumbnails and lists with hundreds of notes |
| Audio lessons | Voices, playback and background behaviour (`expo-speech`) |
| Backups | Automatic backups and restore on the device (tested against a simulated device with real SQLite files) |
| Reminders | Notification timing on the device |
| Code Lab | The sandbox inside the Android WebView (verified in the browser build: JavaScript runs and an infinite loop stops at the time limit) |
| Accessibility | TalkBack reading order and focus in dialogs |

## Needs a new build

The current APK predates these native modules: `expo-clipboard`,
`expo-speech` and `react-native-webview`. Until a new development build or
APK is installed, copy buttons, audio lessons and the Code Lab will not work on
the tablet.

## AI

- **Never run against a live provider.** The server's five adapters (OpenAI,
  Anthropic, Gemini, OpenRouter, Ollama) are built from their documented APIs
  and tested against stubbed responses. A real call needs your key in
  `server/.env`. Default model ids may need overriding there.
- Features built on the AI server and so not yet seen with real answers: the
  Studio, Concept Translator, Build It projects, Reverse Engineering and What
  If, interactive audio questions, AI grading and generation.
- Usage counts in streamed answers are read defensively; if a provider reports
  them differently, usage shows as zero rather than breaking.
- Photos attached to a tutor message are sent once and not stored, so retrying
  that answer after a restart goes without them.
- There is no evaluation suite for the tutor prompt yet; it is versioned
  (2.1.0) and unit-tested.

## Not built

| Item | Note |
| --- | --- |
| Infinite canvas | Planned in [docs/infinite-canvas-plan.md](docs/infinite-canvas-plan.md) |
| Lecture Time Machine (recording with timestamped ink) | Needs the microphone on the device |
| Sync between devices | Optional and large |
| Manim companion | Optional |
| Python in the Code Lab | Highlighting only; only JavaScript runs |
| Bulk image import | PDF import with de-duplication exists |
| Remote text-to-speech | Audio lessons use the device's voices |
| Global keyboard shortcuts on Android | Android sends key events only to the focused view, so it needs a native hook. Ctrl/⌘+K and Ctrl/⌘+B work in the browser build |
| Background backups | Automatic backups run only while the app is open |

## Behaviour to know about

- PDF text search needs Android 15+ (text extraction) and a PDF with a text
  layer. It finds the page and shows a snippet; it does not highlight the match.
- Annotated PDF export skips annotations on rotated pages and says how many.
- Text boxes export in a standard PDF font, so characters outside Latin-1 (for
  example ∫ or ✓) export as `?`.
- On Android 14+, exact-time notifications need the exact-alarm permission,
  which is not requested, so a focus-end notification can arrive slightly late.
  The timer itself is always correct.
- Course "progress" is completed assignments divided by assignments added. It
  is labelled as such and is not an exam-readiness estimate.
- The browser build is for development only. Notebooks render there, but PDFs
  do not (the renderer is native), some motion is skipped, and data is stored in
  the browser.
- Keyword search uses SQLite FTS5 on Android and a slower LIKE fallback in the
  browser build.

## Learning engine

Found while documenting [LEARNING_ENGINE.md](LEARNING_ENGINE.md); none loses data.

- **Little confidence reaches calibration.** Practice-exam evidence stores no
  confidence, and the drill screen does not ask for one, so calibration rests
  on manual evidence and mistake reassessments.
- **The tutor prompt version is not recorded** on conversations or messages,
  so answers cannot yet be traced to the prompt that produced them.
- **Recall due counts can differ by a minute.** The notebook treats covers due
  in the next 60 seconds as due; Home and smart sessions use `due_at <= now`.
- **Two calibration measures.** The observation suggestions in
  `personal/infer.ts` use their own inline cut-offs for over- and
  under-confidence and count any hint, unlike the calibration model.
- **Prerequisite loop checks differ.** Adding an edge checks suggested and
  accepted edges for a loop; accepting one checks only accepted edges.
- **Stale mastery in some places.** Portfolio and search read `mastery_cache`,
  which is refreshed when the Knowledge screen, Home, the exam center, Concept
  DNA or an export loads the learner model.
- Smaller: challenge descriptions list every generator in the pool though
  medium and hard draw four of five; flashcard "mastered" counts include
  suspended cards; the first-notebook achievement counts deleted notebooks.

## Design system

- Some motion tokens (`motion.stagger`, `riseDistance`, `duration.base`,
  `duration.enter`) are unused; the Overview entrance, sheets and toasts use
  their own timings. `innerRadius()` is unused.

## Permissions

The APK (0.4.0, same as 0.3.0) declares `SYSTEM_ALERT_WINDOW` (draw over other
apps) and `RECORD_AUDIO`, which come from library defaults; Emerald uses
neither yet. They could be removed with `android.blockedPermissions` in
`app.config.ts`, keeping `RECORD_AUDIO` if the Lecture Time Machine is built.
Android asks before granting either, so nothing is used without consent.

## Dependencies

`npm audit` reports 20 moderate issues, all from `minimatch` (a regular
expression denial of service) pulled in by Expo's build tooling
(`@expo/fingerprint`) and Jest. None of it ships in the app. The suggested fix
downgrades Expo, so it is left until Expo updates its dependency. The AI server
has no runtime dependencies.

## Development

- Jest's `testMatch` is rooted at `<rootDir>/tests`, so the suite does not run
  from a git worktree nested inside the project folder; run it from the main
  checkout.
- Metro in this project does not pick up some file changes reliably on Windows;
  restart it with `--clear` if the browser preview shows stale code.

# Learning engine

Emerald keeps two kinds of learning data apart. Activity records (flashcard reviews, graded exam answers, drill answers, journal entries, study sessions) are stored as they happened. Everything else (memory state, mastery levels, readiness ranges, suggestions, XP) is derived from those records by small, pure functions that can be recomputed at any time. Scheduling uses FSRS through `ts-fsrs`. Concept mastery uses Bayesian Knowledge Tracing (BKT) with fixed priors plus explicit level rules. Planning on Home, in smart sessions and in the exam center is rule-based and deterministic; the only AI step in this area is the optional choice of what each study-plan session covers, and the tutor prompt that receives the learner's preferences. This document describes each part, the files that implement it and the constants it uses.

## Contents

1. [Measured and heuristic](#measured-and-heuristic)
2. [Flashcard scheduling](#flashcard-scheduling)
3. [Recall covers](#recall-covers)
4. [Concepts and the knowledge graph](#concepts-and-the-knowledge-graph)
5. [Learning evidence](#learning-evidence)
6. [Mastery estimates](#mastery-estimates)
7. [Confidence calibration](#confidence-calibration)
8. [Mistake journal](#mistake-journal)
9. [Why am I stuck](#why-am-i-stuck)
10. [Drills](#drills)
11. [Daily challenges and exam campaigns](#daily-challenges-and-exam-campaigns)
12. [Practice exams](#practice-exams)
13. [Exam center](#exam-center)
14. [Next steps on Home](#next-steps-on-home)
15. [Smart sessions](#smart-sessions)
16. [Study plans](#study-plans)
17. [Progress: XP, quests, achievements, wallet](#progress-xp-quests-achievements-wallet)
18. [Personalisation and the tutor prompt](#personalisation-and-the-tutor-prompt)
19. [Connections](#connections)
20. [Where the derived data is refreshed](#where-the-derived-data-is-refreshed)

## Measured and heuristic

| Quantity | Status |
| --- | --- |
| Flashcard due dates, stability, difficulty, recall probability | Model output (FSRS-7 default weights, not fitted per user) |
| p(known) per concept | Model output (BKT with documented priors, not fitted) |
| Uncertainty per concept | Heuristic (weighted Beta spread, 90-day recency decay) |
| Mastery level | Rule-based classification over evidence |
| Calibration bias and Brier score | Measured from rated attempts; confidence-to-probability mapping is a fixed heuristic |
| Weak topics, drill means, challenge scores | Measured (plain averages of recorded outcomes) |
| Exam readiness range | Heuristic built on p(known) and uncertainty |
| Priorities, next steps, smart sessions, observations | Heuristic rules with fixed thresholds |
| XP, quests, achievements | Counted from stored activity |

## Flashcard scheduling

Files: `src/features/flashcards/srs.ts`, `src/features/flashcards/session.ts`, `src/features/flashcards/StudySession.tsx`, `src/features/flashcards/StudySummary.tsx`, `src/database/repositories/flashcards.ts`.

### Scheduler

One `DefaultScheduler` from `ts-fsrs` is created lazily and reused (`getScheduler`). Grades map 1 Again, 2 Hard, 3 Good, 4 Easy.

| Setting | Value |
| --- | --- |
| Model | `FSRS-7` |
| `desiredRetention` | 0.9 |
| `learningSteps` | `1m`, `10m` |
| `relearningSteps` | `10m` |
| `enableShortTerm` | true |
| `allowModelOverride` | false (keeps the learning steps instead of jumping to multi-day intervals) |
| `enableFuzz` | true |
| `maximumInterval` | 3650 days |

Card states: New 0, Learning 1, Review 2, Relearning 3. The full memory state (`SrsState`: state, due time, stability, fast stability, difficulty, scheduled days, learning step, schedule status, reps, lapses, last review) is stored on each `flashcards` row. `recallProbability` asks the model's forgetting curve for the current recall chance (0 for new cards). `previewCard` gives each button's next due time.

### Study queue

`flashcardsRepo.studyQueue` returns, in order:

1. Due learning and relearning cards.
2. Due review cards, most overdue first.
3. New cards in creation order, limited per deck per calendar day.

`NEW_CARDS_PER_DAY` is 20. "Introduced today" counts reviews logged since local midnight while the card was still new (`flashcard_reviews.state = 0`). `newAllowance(fresh, introduced) = min(fresh, max(0, 20 − introduced))`. After a session the summary offers "Learn more new", which adds `MORE_NEW = 10` cards beyond the limit for that session (`extraNew`). `dueCount` and the deck list use the same rules, so badge counts match the queue.

`createQueue` (session.ts) spreads new cards evenly among reviews: new card *i* goes after review number `round((i + 1) × reviews / (new + 1))`, so a session does not end on a block of new material.

Learning cards due within `LEARN_AHEAD_MS` (20 minutes) stay in the running session in a `waiting` list. A waiting card that has become due is shown before the next ready card; when nothing else is ready, the earliest waiting card is shown early. `requeue` puts a rated card back only if it is due again within the window and is not suspended.

Answer time is capped at `MAX_ANSWER_MS` (5 minutes) per answer. The session summary's "recall" is the share of answers that were not Again.

### Undo

`recordReview` stores the previous `SrsState` as JSON in `flashcard_reviews.previous` together with the review, inside one transaction. `undoReview` restores that state, deletes the review row and deletes the learning evidence the review wrote. The session keeps up to `UNDO_DEPTH = 50` undo entries (`StudySession.tsx`); the hardware key `U` also undoes. Because XP and quests are recomputed from `flashcard_reviews`, an undone review also stops counting there.

### Mastery stages

`MASTERED_STABILITY_DAYS` is 21. `flashcardsRepo.stats` reports:

| Stage | Rule |
| --- | --- |
| New | state 0 |
| Learning | state 1 or 3 |
| Young | state 2 and stability < 21 days |
| Mastered | state 2 and stability ≥ 21 days |

The 30-day recall rate is the share of reviews of cards already in Review state that were not Again. Card mastery here is about memory only and is separate from concept mastery below.

`resetCard` returns a card to New and keeps its review history.

## Recall covers

Files: `src/database/repositories/recall.ts`, `src/features/recall/RecallLayer.tsx`, `src/features/recall/RecallDueCard.tsx`, `src/features/notebooks/NotebookEditor.tsx`, migration `010_recall.ts`.

A recall cover hides a rectangle (optionally a lasso outline, padded by `COVER_PAD = 8`) of a notebook page; the ink underneath is unchanged. Each cover carries its own `SrsState` as JSON and is scheduled by the same `reviewCard` FSRS call as flashcards, with the same four grades. `recallRepo.review` updates `srs`, `due_at`, `reviews` and `last_grade`.

Differences from flashcards:

- No review log, no undo and no learning evidence. Cover reviews do not count towards XP, quests or concept mastery.
- No daily new limit. A new cover is due immediately.
- In the notebook, `isDue` treats anything due within the next 60 seconds as due. `dueByNotebook` (used on Home and in the due list) uses `due_at <= now` with no grace period.

## Concepts and the knowledge graph

Files: `src/database/repositories/knowledge.ts`, `src/features/knowledge/model/types.ts`, `src/features/knowledge/model/rules.ts`, migration `006_learning.ts`.

A concept is the unit the learner model tracks. It may be tied to a course topic (at most one concept per topic, enforced by a unique index) or stand alone. `createFromTopics` makes one concept per topic of a course that has none yet. Deleting a concept deletes its evidence, edges and cache row; journal entries stay, unlinked.

### Edge types

`concept_edges` holds typed, explained connections. Types: `prerequisite_of`, `application_of`, `derived_from`, `equivalent_representation`, `generalization_of`, `special_case_of`, `computational_implementation_of`, `physical_interpretation_of`, `contrasts_with`, `commonly_confused_with`. The last three plus `equivalent_representation` are symmetric and are stored with the smaller id first (`normalizeEdge`), so A–B and B–A are one row. `(from_id, to_id, type)` is unique.

### Validation (`edgeProblem`)

- Both ends set and different.
- An explanation of at least `MIN_EXPLANATION_CHARS = 20` characters and `MIN_EXPLANATION_WORDS = 4` words, at most 2,000 characters.
- Explanations that only assert similarity ("related", "similar", "see also", and so on) are rejected.
- Confidence between 0 and 1.

### Acceptance

Each edge has an origin (`user`, `ai`, `system`) and a status (`suggested`, `accepted`, `rejected`). In `addEdge`, an edge made by the user is accepted at once; any other origin starts as suggested. Concept DNA in Studio is the only place that currently creates `ai` edges. Only accepted edges are used by prerequisites, the exam center and Connections.

### Prerequisites

`prerequisite_of` edges may not form a cycle (`createsPrerequisiteCycle`, a depth-first search from the target back to the source). `addEdge` checks against all prerequisite edges that are not rejected; `setEdgeStatus(..., 'accepted')` checks against accepted ones. `prerequisitesOf` (knowledge/queries.ts) returns the accepted prerequisites of a concept. A prerequisite counts as weak when it has evidence and p(known) < `WEAK_PREREQUISITE_P = 0.6`; a prerequisite with no evidence is never treated as weak.

## Learning evidence

Files: `src/database/repositories/learningEvidence.ts`, `src/database/repositories/knowledge.ts`, `src/database/repositories/drills.ts`, `src/database/repositories/lessons.ts`.

`learning_evidence` is the original record the learner model reads. Each row has a concept, a source kind, an outcome 0–1, whether the work was independent, hints used, an evidence kind, optional difficulty (0–1), optional confidence (1–5) and optional delay in days.

Evidence kinds: `recall`, `procedure`, `explanation`, `modeling`, `interpretation`, `transfer`, `strategy`. Source kinds: `flashcard_review`, `exam_answer`, `self_check`, `tutor`, `lab_prediction`, `manual`.

### Mapping items to concepts

`conceptIdsFor` matches an item to concepts when its `topic_id` equals the concept's topic, or when its free-text topic equals (case-insensitive, trimmed) the concept's name or the concept's topic name and the courses do not conflict. Items that match nothing write no evidence.

### Writers

| Source | Where | Kind | Outcome | Notes |
| --- | --- | --- | --- | --- |
| Flashcard review | `recordFlashcardEvidence` | recall | Again 0, Hard 0.8, Good 1, Easy 1 | First review of a new card is skipped (exposure, not retrieval). Delay = days since previous review. Removed on undo. |
| Practice exam answer | `recordExamEvidence` | from the question's assessment type, else by format | points earned / points possible | Rewritten on every grade change. Difficulty easy 0.3, medium 0.5, hard 0.8. Always independent, no hints, no confidence. |
| Drill answer | `drillsRepo.record` | strategy drills `strategy`, literacy drills `interpretation` | item score | Source `self_check`, id `drill:<attempt>`. Cleared with the drill history. |
| Lesson block | `lessonsRepo.saveProgress` | choice check recall, numeric check procedure, text check explanation, recall block recall, marked prediction modeling | block score | One row per block per run, replaced on re-answer. |
| Mistake reassessment | `recordReassessment` | chosen by the learner | entered | Source `self_check`, id `mistake:<id>`, delay = days since the mistake. |
| Formula library check | `FormulaDetail.tsx` | recall or explanation | entered | Only when the formula is linked to a concept. |
| Concept DNA check | `DnaView.tsx` | recall | got 1, partly 0.5, missed 0 | Self-rated. |
| Build-it project | `ProjectView.tsx` | procedure | from the project | Recorded once per project. |
| Manual entry | `EvidenceFormScreen.tsx` | chosen | entered | Sources self-check, tutor, lab prediction or manual. |

Format defaults (`QUESTION_KIND`): multiple choice and true/false are recall, short answer is explanation, maths, code and handwritten are procedure. Assessment types map as in `ASSESSMENT_EVIDENCE` (`src/features/practice/assessment.ts`), for example calculate → procedure, explain → explanation, spot the error → interpretation, predict → modeling, choose a method → strategy, unfamiliar problem → transfer.

A unique index on `(source_kind, source_id, concept_id)` for flashcard and exam rows keeps re-grading and backfill from duplicating. `backfillEvidence` derives evidence from review and attempt history recorded before concepts existed.

### Exposure

`exposureCounts` counts linked flashcards (studied or not) and assignments on the concept's topic. Exposure moves a concept from Unexplored to Introduced and nothing further.

## Mastery estimates

Files: `src/features/knowledge/model/` (`bkt.ts`, `uncertainty.ts`, `levels.ts`, `estimate.ts`, `nextChallenge.ts`), `src/features/knowledge/queries.ts`.

`estimateConcept` combines three independent outputs: p(known), uncertainty and a level. `MODEL_VERSION` is 1.

### p(known): BKT

Priors (documented, not fitted): `pL0 = 0.20`, `pT = 0.10`, `pG = 0.20`, `pS = 0.10`. Adjustments per observation:

- Recall items: guess + 0.05.
- Each hint: guess + 0.10, at most three hints counted.
- Not independent: guess + 0.20.
- Guess capped at 0.60.
- Slip = `pS × (0.5 + difficulty)`, unknown difficulty counts as 0.5, capped at 0.30. An easy item (0) gives 0.05, a hard one (1) gives 0.15.

Partial outcomes are soft evidence: the posterior is the outcome-weighted mix of the "correct" and "incorrect" posteriors, then the learning transition is applied. Evidence is processed oldest first. With no evidence p(known) is `null`, not the prior, so unassessed concepts are never shown as weak. There is no forgetting term.

### Uncertainty

Each observation adds `w × outcome` to α and `w × (1 − outcome)` to β of a Beta(1, 1). Weight `w = help × exp(−age / 90 days)`, where help is 1 for independent hint-free work and 0.5 otherwise. Uncertainty is the Beta's standard deviation divided by `sqrt(1/12)`, so no evidence gives 1. Bands: none (no evidence), high ≥ 0.6, moderate ≥ 0.3, low below that.

### Levels

A success is an outcome ≥ `SUCCESS_THRESHOLD = 0.8`. An independent success also needs independent work and no hints.

| Level | Rule |
| --- | --- |
| Unexplored | No evidence and no exposure |
| Introduced | Exposure only, or attempts with no success |
| Recognized | A successful recall, or any success that came only with help |
| Understood | A successful explanation, interpretation or modeling attempt |
| Applied | An independent success on procedure, strategy or transfer |
| Proficient | Independent successes in at least 2 kinds, help share ≤ 0.25, p(known) ≥ 0.70 |
| Mastered | Proficient, plus an independent transfer success, plus an independent success with delay ≥ `RETENTION_DAYS = 7`, plus p(known) ≥ 0.85 |

Delay is the source's own delay when it has one (flashcards), otherwise the gap since the previous evidence on that concept. Each result carries a plain-language reason and what the next level still needs.

### Next challenge

`nextChallenge` first sends the learner to the weakest prerequisite with evidence and p(known) < 0.6 (ties by lower p, then name). Otherwise it asks for the evidence the next level lacks: recall, then explanation, then an independent procedure, then a second kind (explanation, or interpretation if explanation is already shown), then transfer, then a retention check no earlier than 7 days after the last evidence, then more practice until p(known) reaches 0.85. A mastered concept gets an occasional delayed transfer problem.

### Mastery cache

`mastery_cache` stores level, p(known), uncertainty, evidence count, last evidence time, reason and model version per concept. It is derived only and can be dropped. `loadKnowledge` recomputes every estimate and rewrites the whole cache when `cacheIsStale` finds a change in row count, model version, level, evidence count, last evidence time, null-ness of p(known), or p(known) by more than 0.005. Uncertainty drift over time alone does not trigger a write. Portfolio and search read the cache directly.

## Confidence calibration

File: `src/features/knowledge/model/calibration.ts`. Shown per concept (`ConceptDetail.tsx`) and overall (`DataPanel.tsx`).

Calibration is descriptive. Confidence 1–5 is read as an expected chance of 10, 30, 50, 70 or 90% (`confidenceToChance`).

- Bias = mean expected chance − mean outcome over rated attempts. Needs `MIN_RATED = 3` rated attempts. Above +0.15 reads as overconfident, below −0.15 as underconfident, otherwise calibrated.
- Brier score = mean of (expected − outcome)²; lower is better.
- Hint reliance: share of attempts with help or hints, and success rates with and without.
- Procedural vs conceptual gap: success rate on procedure/strategy against explanation/interpretation/modeling, reported when each side has at least 2 attempts and the difference is at least 0.25.

Confidence reaches evidence only from the manual evidence form and mistake reassessments today. Exam, lesson, formula and Studio evidence store no confidence; drills accept one in the repository but the drill screen does not pass it.

## Mistake journal

Files: `src/database/repositories/knowledge.ts`, `src/features/knowledge/model/rules.ts`, `src/features/knowledge/drafts.ts`, `src/features/knowledge/MistakeFormScreen.tsx`.

Each entry records the problem, the attempt, the incorrect step, the correct reasoning, a suspected cause, an error type and linked concepts. Error types: notation, prerequisite, concept, strategy, algebra, arithmetic, interpretation, identity, hint, retention, unclassified.

`draftFromAnswer` prefills an entry from a graded exam answer, leaving cause and error type for the learner, with the answer as its source. New entries default to a reassessment date `REASSESS_AFTER_DAYS = 7` days after they happened.

### Statuses

| From | Allowed to |
| --- | --- |
| suspected | verified, rejected, resolved |
| verified | suspected, rejected, resolved |
| rejected | suspected |
| resolved | verified |

"Resolved" is accepted only when `findResolvingEvidence` finds evidence on a linked concept that is an independent, hint-free success (≥ 0.8), dated at or after both the reassessment date and one day (`MIN_RESOLVE_DELAY_DAYS = 1`) after the mistake, is not a flashcard review, and is not the original answer itself. The earliest qualifying row is stored as `resolution_evidence_id`.

`recordReassessment` writes a self-check evidence row on every linked concept (at least one concept is required), appends the attempt to the entry's history and reports whether the entry can now be resolved.

## Why am I stuck

Files: `src/features/stuck/diagnose.ts`, `src/features/stuck/StuckScreen.tsx`.

An offline checklist of nine yes/no/unsure questions asked one at a time in a fixed order: comprehension, notation, objective, prerequisite, strategy, representation, calculation, interpretation, transfer. The first answer that is not the "fine" answer, or any "unsure", ends the diagnosis with that cause (the transfer question is fine on "no"). Each cause has a title, an explanation, concrete actions, an optional link (formula library, Knowledge) and the closest journal error type for logging it. If every check passes, a generic "no single obstacle" result suggests a break, explaining aloud or the tutor's `why_stuck` mode. Nothing is stored unless the learner logs a journal entry.

## Drills

Files: `src/features/drills/` (`strategy.ts`, `literacy.ts`, `scoring.ts`, `DrillSessionScreen.tsx`), `src/database/repositories/drills.ts`.

Two built-in banks, checked on the device:

- **Strategy recognition**: choose the method a problem needs and say why. Seven families (integration, quadratics, ODEs, data structures, algorithms, circuits, distributions).
- **Mathematical literacy**: notation, words to equations, units, equivalent forms, operator order, estimation and graph reading. Graph items are generated from a seed.

Scoring:

| Item | Score |
| --- | --- |
| Choice | 1 or 0 |
| Numeric | 1 within the item's absolute tolerance (plus a 1e-9 relative margin), else 0 |
| Estimate | 1 within the item's factor (default 3), 0.5 within its square, else 0 |
| Strategy | wrong method 0; right method 1.0 if the reason named the deciding feature, 0.85 partly, 0.6 not or skipped |

A strategy pick without a good reason therefore stays below the 0.8 success line. Sessions are 5, 10 or 15 items, shuffled within each category and interleaved across categories; the same seed gives the same session. `recognitionVsExecution` compares mean `strategy` and `procedure` outcomes on a concept and shows a note when each has at least 2 observations and they differ by more than 0.25. Per-category stats report a recent mean over the last five answers once there are at least three.

## Daily challenges and exam campaigns

Files: `src/features/challenges/generators.ts`, `src/features/challenges/campaign.ts`, `src/database/repositories/challenges.ts`, migration `020_challenges.ts`.

### Daily challenge

The set is seeded by an FNV-1a hash of `"<local date>:<difficulty>"`, so it is the same for everyone on a given day. Easy draws 4 of 4 warm-up generators; medium draws 4 of 5 medium generators plus one strategy item; hard draws 4 of 5 hard generators, 1 medium and one strategy item. Answers are computed in closed form and checked with the drill scorers. `SOLVED_SHARE = 0.8`. `daily_challenges` stores only completions, one row per day and difficulty, keeping the best score on replay. There is no streak, and challenges write no evidence and give no XP.

### Exam campaign

For each exam within `CAMPAIGN_HORIZON_DAYS = 60`, `buildCampaign` derives six stages from existing records; nothing is ticked by hand and a stage can reopen.

| Stage | Done when |
| --- | --- |
| Map what it covers | the exam has scoped topics or the course has concepts |
| Show something on every concept | every course concept has evidence |
| Sit a practice exam | a submitted attempt on the course exists |
| Close open mistakes | no suspected or verified mistakes on the course |
| Score 80% | best submitted share ≥ `STRONG_MOCK_SHARE = 0.8` |
| Final recall | opens `FINAL_REVIEW_DAYS = 3` days before; done when, since it opened, there is a flashcard review in one of the course's decks, a review of a covered note in one of its notebooks, or `recall`-kind evidence on one of its concepts |

## Practice exams

Files: `src/features/practice/grading.ts`, `src/features/practice/assessment.ts`, `src/features/practice/aiGrading.ts`, `src/database/repositories/practice.ts`.

`gradeAnswer` is deterministic:

- Multiple choice, one answer: all or nothing. Several answers: `max(0, (right − wrong) / correct)` of the points; only an exact match is "correct".
- True/false: all or nothing.
- Short answer: matches any accepted answer after normalising case, accents, punctuation and whitespace, or numerically within tolerance. Otherwise it is left for review, not marked wrong.
- Maths: a small evaluator accepts numbers, fractions, scientific notation, `pi`, `e`, `sqrt` and simple LaTeX, compared within the tolerance (default `1e-9 × max(1, |expected|)`). Anything that is not a plain number needs review.
- Code and handwritten: always need review (AI or manual).
- An empty answer earns 0.

`submitAttempt` grades every question, caps the recorded duration at the time limit (at most `MAX_TIME_LIMIT = 600` minutes), recomputes the score and writes evidence in one transaction. `applyGrades` and `overrideAnswer` clamp points to the question's maximum and rewrite evidence. In practice mode, "Check answer" grades one answer before submission and locks it.

`weakTopics` groups graded answers of submitted attempts by the question's free-text topic, falling back to its course topic name, and orders them by earned / possible points, weakest first. It is measured accuracy, independent of the learner model. The weak topics panel can limit it to the last 30 days.

## Exam center

Files: `src/features/examcenter/readiness.ts`, `src/features/examcenter/queries.ts`, `src/database/repositories/examPlans.ts`.

`buildScope` collects the exam's concepts: with an explicit scope, concepts on the scoped topics with their importance (low 1, normal 2, high 3); otherwise every concept of the course at normal importance. Scoped topics without a concept appear as untracked items.

### Readiness

Each concept gives an interval: with evidence, p(known) ± `1.64 × uncertainty × sqrt(1/12)`, clamped to [0, 1]; without evidence, [0, 1]. Intervals are averaged with importance weights. The result is always a range, described as the share of concepts likely known, never as a grade. Confidence follows width: under 0.25 fair, under 0.5 moderate, otherwise low. Coverage is the importance-weighted share of concepts with any evidence.

`missingEvidence` lists what each concept lacks: untracked, no evidence, no independent success, only recall, last evidence older than `STALE_DAYS = 21`, or (for high importance) no transfer evidence.

### Priorities

`prioritize` scores each concept, then multiplies by an importance weight (low 0.6, normal 1, high 1.5):

| Reason | Score |
| --- | --- |
| Weakness | 1 − p(known); unassessed 0.5 |
| No evidence | + 0.3 |
| Weak accepted prerequisite | + 0.3 |
| Last evidence older than `OVERDUE_DAYS = 14` | + 0.2 |
| Help share > 0.25 | + 0.15 |
| Open mistakes | + 0.1 each, at most + 0.3 |

The top three priorities get a `nextChallenge`. The matrix bands concepts as no evidence, weak (< 0.6), developing (< 0.85) or strong. Objective stages are introduced (exposure or evidence), practised (any evidence), assessed (an exam answer) and mastered (Mastered level). `finalRevision` returns a fixed checklist only in the last three days.

## Next steps on Home

Files: `src/features/dashboard/nextStep.ts`, `src/features/dashboard/queries.ts`, `src/features/dashboard/NextStepCard.tsx`.

`planNextSteps` builds suggestions from stored records, each with its reason, in this order:

1. Open mistakes whose reassessment date has passed.
2. Due flashcards (same count as the study queue, daily new limit applied).
3. Due recall covers.
4. An exam within `EXAM_SOON_DAYS = 14`.
5. A concept: the assessed concept with the lowest p(known) below 0.6; if none, the unassessed concept with the most exposure. The step text is its `nextChallenge`, which may point to a weak prerequisite instead.

## Smart sessions

Files: `src/features/focus/smartSession.ts`, `src/features/focus/SmartSessionCard.tsx`, `src/stores/sessionPlanStore.ts`.

`planSession` fills a 5, 15, 30 or 60 minute session from the same input as Home plus started lessons. Candidates in priority order, each given its ideal length or what is left, and skipped if less than its minimum remains:

| Block | Ideal | Minimum |
| --- | --- | --- |
| Each due mistake (at most 2) | 5 | 4 |
| Flashcards | 0.5 min per due card, clamped 3–20 | 3 |
| Recall covers | 1 min per due cover, clamped 2–10 | 2 |
| Weakest concept's next challenge | 10 | 8 |
| Unfinished lesson | 2 min per remaining block, clamped 5–15 | 4 |
| Exam within 14 days | 20 | 10 |

Sessions of 15 minutes or more reserve 2 minutes at the end for a reflection block. Leftover minutes go to the longest block. If nothing qualifies, the plan is a single free-study block. Skipped blocks are refilled from later candidates.

`useSessionPlanStore` attaches a plan to one focus session and records which blocks are ticked off. It persists to the settings table under the key `focus.plan`, so the plan survives a restart.

## Study plans

Files: `src/features/planner/slots.ts`, `src/features/planner/topics.ts`, `src/features/planner/StudyPlanScreen.tsx`.

Times are always found without AI. `sessionsFor` gives `round((days / 7) × hours per week × 60 / session minutes)`, at least 1. Defaults: 4 hours a week, 60-minute sessions, Monday to Friday, evening window (18:00–22:00; morning is 08:00–12:00, afternoon 13:00–17:00). `firstFreeSlot` finds the first gap in the window on a day, starting on a quarter hour and keeping 15 minutes clear around calendar entries. `planSlots` spreads sessions evenly over days that have a gap, up to the day before the exam, always including the last available day.

What each session covers comes from weak topics (practice-exam accuracy below 0.8 over at least 2 answers, top 8). Without AI, `fallbackSessions` cycles through weak topics and makes the last session a timed practice run; with no topic data it moves from a first pass to practice problems to mixed review. With AI, the model fills a title and focus for each fixed slot and cannot change their number or times; missing entries fall back. Nothing is added to the calendar until the learner confirms.

## Progress: XP, quests, achievements, wallet

Files: `src/features/progress/rules.ts`, `src/database/repositories/progress.ts`, `src/features/progress/ProgressSync.tsx`, `src/features/progress/ProfileScreen.tsx`, migration `009_progress.ts`.

Four separate measures that never mix: XP (engagement), rank (milestones over lifetime XP), Facets (a cosmetic currency) and mastery (the learner model). Nothing is lost by missing a day; there are no streaks.

### XP

XP is not stored. `progressRepo.activity` groups study sessions, flashcard reviews and submitted exam attempts by local day, and `xpForDay` computes:

| Source | XP | Daily cap |
| --- | --- | --- |
| Study minutes | 1 per minute | 240 |
| Flashcard reviews | 1 per review | 120 |
| Practice attempts | 20 + 20 × score share | first 3 attempts |

Recall covers, drills, challenges and lessons give no XP. Ranks: Seed 0, Sprout 300, Jade 1,200, Emerald 3,000, Scholar 7,000, Sage 14,000, Architect 25,000, Luminary 40,000.

### Quests

Two or three daily and two or three weekly quests are suggested, only for things the learner has (cards, questions); a focus-block quest fills the third daily place when there is nothing else. Daily study minutes target the recent mean over days with study plus 10, capped at the daily goal (45 when there is no history). A focus block counts when a Pomodoro ran to its end and lasted at least 15 minutes; a study day needs at least 10 minutes. Rewards are 10 Facets (daily) and 30 (weekly). Targets can be edited within each template's range; lowering a target below the suggestion lowers the reward in proportion (minimum 2), raising it never raises the reward. Quests can be dismissed and restored.

### Achievements and wallet

Sixteen achievements test lifetime stats (study hours, study days, longest session, reviews, cards written, attempts, best score, notebooks, library size), with rewards from 10 to 120 Facets. `wallet_ledger` holds every credit and purchase with a unique `(reason, ref)`, so a quest or achievement can be credited only once. The balance is the sum of deltas. The shop sells fixed-price banners and frames only.

`ProgressSync` is mounted at the root and runs `progressRepo.sync` 600 ms after sessions, flashcards, practice, notebooks or documents change. It creates missing quests, completes those that reached their target, unlocks achievements and shows a toast. Failures are swallowed so studying is never interrupted.

## Personalisation and the tutor prompt

Files: `src/features/personal/infer.ts`, `src/features/personal/preferences.ts`, `src/features/personal/context.ts`, `src/database/repositories/observations.ts`, `src/features/tutor/prompts.ts`, `src/features/tutor/useTutorChat.ts`, migration `022_observations.ts`.

### Observations

`learner_observations` holds short statements (kinds: strength, difficulty, misconception, habit, preference, goal) that only the learner adds, either written by hand or kept from a suggestion. A dismissed suggestion is kept as a row with its `source_key` so it is not offered again. Each observation can be edited, hidden from the tutor or deleted.

`inferSuggestions` reads the last `WINDOW_DAYS = 90` days and proposes, with the counts it used:

| Suggestion | Threshold |
| --- | --- |
| Reliable on a concept | ≥ 4 evidence rows, mean outcome ≥ 0.85 |
| Finds a concept hard | ≥ 4 evidence rows, mean outcome ≤ 0.5 |
| Repeated error type | ≥ 3 non-rejected journal entries of one classified type (not `hint`) |
| Reaches for hints | ≥ 10 evidence rows, ≥ 50% with hints |
| Sure but wrong | ≥ 8 rows rated 4–5, ≥ 30% of them scored < 0.5 |
| Right when unsure | ≥ 8 rows rated 1–2, ≥ 50% of them scored ≥ 0.8 |
| Preferred time of day | ≥ 5 hours of study, one bucket ≥ 50% (morning 05–12, afternoon 12–17, evening 17–22, night otherwise) |

These are counted patterns, not model estimates. They use raw mean outcome, not p(known).

### Preferences

`TutorPreferences` covers depth, rigor, approach, check questions, examples, difficulty, hints, practice-set length, visuals, application domains and whether to use observations. Each non-default choice maps to one fixed sentence (`CHOICES`), and the Personalisation screen shows the block exactly as built. Stored under the settings key `tutorPreferences` with `PREFERENCES_VERSION = 1`; `sanitizePreferences` drops unknown values.

### Reaching the tutor

`loadPersonalisation(db, courseId)` builds `personalisationBlock`: the preference rules, then up to `MAX_SHARED_OBSERVATIONS = 12` active, shared observations (most recently updated first) whose course is unset or matches the conversation. `tutorInstructions` appends that block last, after the core prompt, mode rules, format, citation and untrusted-material rules; the block itself says the mode's rules win on conflict and that observations must not be used to infer personality traits. Failures return null and never block a request. The Studio audio "ask" feature uses the same block with no course, so it gets only notes not tied to a course. The preview on the Personalisation screen shows the same no-course block.

`TUTOR_PROMPT_VERSION` is `2.1.0`, with a comment asking for a bump on any wording change (major for a new teaching approach, minor for a new mode or rule, patch for wording). Guided modes (`guide`, `discovery`, `why_stuck`, `invent`) share `NO_FULL_ANSWER_RULE`.

## Connections

Files: `src/features/connections/match.ts`, `src/features/connections/load.ts`, `src/features/connections/ConnectionsScreen.tsx`.

Connections shows which concepts an item touches. Items: notebook, document, tutor conversation, practice exam, Lab simulation or concept. Text is read from indexed source chunks, conversation messages, exam prompts and explanations, or the Lab catalogue entry, up to `TEXT_BUDGET = 200,000` characters.

`matchConcepts` finds concept names in the text: whole-word, case-insensitive, an optional `s` or `es` plural, names shorter than 3 characters ignored, and longer names claim their words first. Names that clash across courses resolve to the item's own course. Explicit links (a practice question's topic concept, or the concept itself) rank first, then concepts by mention count; at most `MAX_CONCEPTS = 8`. For each, the screen shows its accepted edges by confidence and up to `MAX_RELATED = 6` other items that mention it. Related items are found in two steps: a SQL `LIKE` search reads up to 80 candidate rows per kind, then the same whole-word match keeps only real mentions (so "rate" does not match "integrate"). Exams also match by topic; Lab entries are matched by whole word directly.

## Where the derived data is refreshed

| Derived data | Recomputed |
| --- | --- |
| Card memory state | On each rating (`reviewCard`), restored on undo |
| Concept estimates and `mastery_cache` | On every `loadKnowledge`: Knowledge screen, Home next steps, exam center, Studio Concept DNA, knowledge export |
| Exam evidence | On submit, AI grading and manual override |
| XP, rank, quest progress | On read, from activity tables |
| Quest completion, achievements, Facets | `ProgressSync` after activity changes |
| Observation suggestions | When the Personalisation screen loads |

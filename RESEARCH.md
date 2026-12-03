# Research behind Emerald's design

This document records the learning-science evidence that Emerald's design decisions rest on. Each section gives the claim, how strong the evidence is and where it stops, and the design decision it supports. Row numbers such as 2.40 refer to [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md). Numbers in square brackets refer to the reference list at the end.

Emerald has one user: a university engineering, computer science and maths student. Most of the research below was done with school pupils or undergraduates in short laboratory or classroom studies. Where a finding may not carry over to a single self-directed adult studying technical material for months, the section says so.

## How to read this document

- "Strong" means several independent experiments plus at least one meta-analysis or major review agree.
- "Moderate" means consistent findings with known boundary conditions or a smaller evidence base.
- "Limited" means promising but thin, contested, or mostly from one research group.
- Effect sizes are given only where they come directly from a cited meta-analysis or study. They are averages over very different studies and should not be read as the gain Emerald will produce.

## Retrieval practice

**Claim.** Trying to recall information strengthens long-term memory more than re-reading it for the same time. The benefit holds for free recall, cued recall and, to a lesser degree, for applying the knowledge to new questions.

**Evidence.** Strong. Roediger and Karpicke found that re-reading gave better scores five minutes later, but testing gave better scores after two days and a week [52]. Rowland's meta-analysis of testing versus restudy reports a mean effect of about g = 0.50 [55]; Adesope and colleagues report a similar moderate overall benefit across classroom and laboratory studies [1]. Dunlosky and colleagues rated practice testing one of only two "high utility" techniques [25]. Limits: the benefit is larger when feedback follows the attempt and when the first attempt succeeds often enough; very low initial success weakens it [55]. Most studies use prose or word lists rather than multi-step derivations.

**Emerald decisions.**
- Flashcards (1.11), practice exams (1.10) and the tutor's Quiz me mode ask the student to produce an answer before showing one.
- The Recall Overlay (3.13) hides parts of the student's own notes for recall instead of offering a re-read.
- Assessment types (2.42) include explain, derive, spot the error and predict, so retrieval is not limited to definitions.
- Feedback always follows an attempt. A failed attempt is shown with the correct answer, not just a score.

## Spacing

**Claim.** Spreading study of the same material over separate sessions produces better retention than the same time massed in one session. The best gap grows with how long the material must be remembered.

**Evidence.** Strong. Cepeda and colleagues' review of several hundred comparisons found a reliable benefit of distributed over massed practice [13]. A later large study found that the optimal gap increases with the retention interval but shrinks as a proportion of it [14]. Bjork's account of "desirable difficulties" explains why spacing feels less effective while it is happening [6, 7]. Limits: most data come from verbal material; the optimal gap for complex procedural skills is less well mapped. Exact optimal schedules are estimates, not laws.

**Emerald decisions.**
- FSRS schedules flashcard reviews (1.11); see the FSRS section.
- Exam study plans (1.12) spread sessions across the weeks before an exam and end with a timed run, rather than packing study into the last days.
- Mistake Journal items (3.11) are reassessed after a delay, not straight after the correction.

## Interleaving

**Claim.** Mixing problems of different types within a practice session, instead of blocking all problems of one type together, improves later performance on mixed tests. Part of the benefit is learning to recognise which method a problem needs.

**Evidence.** Moderate to strong for mathematics, with clear moderators. Rohrer and Taylor found that shuffled maths practice gave lower scores during practice but much higher scores a week later [54]. A randomised controlled trial in 54 classrooms found a large benefit on a delayed, unannounced test [53]. Kornell and Bjork found interleaving helped people learn painters' styles, even though most participants believed blocking had helped them more [38]. Brunmair and Richter's meta-analysis reports a moderate overall effect (g of about 0.42) but finds it depends on the material: interleaving helps most when categories look similar and must be told apart, and it can hurt for some verbal material [10]. Limits: interleaving is not shown to help at the very start of learning a new method.

**Emerald decisions.**
- Strategy recognition practice (3.7) mixes problem types and asks "which method applies here and why" before any working. It is tracked separately from execution.
- Practice exams and smart sessions (3.21) draw from several topics once each topic has been introduced. New topics are first practised in a block.
- The app tells the student that mixed sessions feel harder and that this is expected, because learners tend to misjudge which schedule works better [37, 38].

## Elaborative interrogation

**Claim.** Asking "why is this true?" and generating an answer helps people remember and understand facts, especially when they have some prior knowledge to draw on.

**Evidence.** Moderate. Pressley and colleagues found large gains when learners generated explanations for facts in response to why-questions [49]. Dunlosky and colleagues rated it "moderate utility": reliable for factual material, less tested with complex material and long delays, and dependent on prior knowledge [25].

**Emerald decisions.**
- The tutor's Explain and Teach modes end key points with a why-question for the student to answer, rather than another paragraph.
- Typed edges in the knowledge graph (4.1) carry an explanation, and the student can be asked to supply it before it is shown.

## Self-explanation

**Claim.** Learners who explain each step of an example or text to themselves (why the step follows, what principle it uses) learn more and transfer better than those who do not.

**Evidence.** Moderate to strong. Chi and colleagues found that stronger physics students produced more self-explanations while studying worked examples [15], and that prompting eighth-graders to self-explain improved understanding [16]; both studies were small. Bisra and colleagues' meta-analysis of prompted self-explanation reports g of about 0.55 [5]. Limits: the quality of explanations matters more than their number, and prompts that are too open can add load for novices.

**Emerald decisions.**
- The Prediction Lab (3.10) ends with "explain the difference between your prediction and the result".
- Check my work and the explain assessment type (2.42) ask the student to justify steps, and the AI grader looks for the principle named, not wording.
- Prompts are specific ("Which law gives this line?") rather than "Explain your thinking".

## Worked examples and the expertise-reversal effect

**Claim.** For novices, studying worked examples is more efficient than solving the equivalent problems unaided. As expertise grows, the advantage disappears and can reverse: experts learn more from solving problems.

**Evidence.** Strong for the worked-example effect in well-structured domains such as algebra, physics and programming [51, 60]. The expertise-reversal effect is well replicated [32]. Renkl's review adds that examples work best when combined with self-explanation prompts and gradually faded, removing steps one at a time [51].

**Emerald decisions.**
- In Teach mode the tutor shows a complete worked example first when the learner model has little evidence for a concept, then fades steps in following problems.
- When mastery is high, the tutor switches to unaided problems and stops offering full solutions unless asked.
- Guide me gives hints, not full solutions, so the student does the remaining steps.

## Cognitive load theory

**Claim.** Working memory is limited when handling new information. Instruction that wastes it on irrelevant processing (searching for where information is, decoding a cluttered display) leaves less for learning.

**Evidence.** Moderate to strong as a framework. Sweller showed that means-ends problem solving can occupy working memory without building schemas [59]; later work developed the theory and its instructional effects [61]. Limits: cognitive load is hard to measure directly, and some critics say the theory can explain results after the fact more easily than it predicts them. Emerald uses it as a design heuristic, not a measurement.

**Emerald decisions.**
- Split view (document beside notebook or tutor) avoids flipping between screens to combine sources.
- Why Am I Stuck (3.12) asks one diagnostic question at a time.
- Lab simulations (2.33) have pause, step, back and speed controls so the student sets the pace.
- Interfaces show only the controls needed for the current task; decoration is avoided.

## Problem-based learning and productive failure

**Claim.** Attempting a problem before being taught the method can improve conceptual understanding and transfer, provided structured instruction follows. Leaving learners to discover methods with little guidance is generally less effective than explicit instruction for novices.

**Evidence.** Moderate, and contested. Kapur's productive failure studies found that students who tried to solve complex problems before instruction outperformed those taught first on conceptual and transfer items [33]. Kapur later separated productive from unproductive failure [34]. Sinha and Kapur's meta-analysis reports a modest overall advantage for problem solving before instruction (g of about 0.36), larger when the design follows productive failure principles closely [57]. On the other side, Kirschner, Sweller and Clark argue that minimally guided instruction is less effective and less efficient for novices [36]; Hmelo-Silver and colleagues reply that well-designed problem-based learning is heavily scaffolded [30]. Both sides agree that unguided discovery without consolidation is a poor default.

**Emerald decisions.**
- Discovery mode (3.9) and Invent It Yourself (4.8) present a problem first, but always end with a consolidation step that teaches the canonical method and compares it with the student's attempts.
- These modes are optional and suggested when the student already has some prior knowledge, not for a first encounter.
- Failure in these modes is not recorded as weak mastery; it is labelled exploration.

## Mastery learning

**Claim.** Learners progress further when they move on only after showing they have mastered prerequisite material, with corrective feedback and more time when needed.

**Evidence.** Moderate. Bloom reported that one-to-one tutoring with mastery methods produced gains of about two standard deviations, and group mastery learning about one [8]. Kulik and colleagues' meta-analysis found positive effects, around half a standard deviation on average [39]. Slavin found much smaller effects on standardised tests in longer studies [58]. VanLehn's review found human tutoring well below two standard deviations (around 0.8) and step-based tutoring systems close to that [62]. Rawson and Dunlosky show that a mastery criterion is more durable when it requires correct recall in several spaced sessions, not once [50].

**Emerald decisions.**
- Seven mastery levels from Unexplored to Mastered (2.40). The top levels require evidence of transfer (a new kind of question, not a repeat) and delayed retention (success after a gap of days), not just a run of correct answers in one sitting.
- Readiness (2.43) is never presented as a "two sigma" promise.

## Metacognition and confidence calibration

**Claim.** Learners who monitor what they know accurately make better study decisions. Most learners are overconfident after easy-feeling study such as re-reading, and they stop studying too early as a result.

**Evidence.** Moderate to strong. Flavell framed metacognitive monitoring [26]. Koriat and Bjork showed how study conditions create illusions of competence [37]. Dunlosky and Rawson found that overconfident students ended study too early and retained less [24]. Butterfield and Metcalfe found that errors made with high confidence are corrected more readily after feedback (hypercorrection) [12], and Metcalfe's review argues that errors followed by feedback can aid learning [42].

**Emerald decisions.**
- Confidence calibration (3.22): before seeing an answer the student can rate confidence; Emerald later shows how often each confidence level was right.
- High-confidence errors are flagged in the Mistake Journal (3.11) for early reassessment.
- The Mistake Journal separates verified errors from suspected ones and lets the student correct the classification (2.39).
- Analytics shows actual recall alongside how ready the student felt, without judging.

## Transfer

**Claim.** Learning in one context does not automatically carry over to different contexts. Near transfer is common; far transfer is rarer and needs deliberate practice with varied problems.

**Evidence.** Moderate. Barnett and Ceci set out a taxonomy of how far transfer can be (content, context, time, modality) [4]. Butler found repeated testing produced better transfer than repeated studying [11], and Pan and Rickard's meta-analysis reports a positive average transfer effect of testing (about d = 0.40) with wide variation [46]. Gick and Holyoak showed that people often fail to apply a known solution to an analogous problem unless prompted [28].

**Emerald decisions.**
- "Mastery requires transfer plus delayed retention" (2.40).
- The applied-scenario rubric (2.19) and Build It projects (4.5) ask for the concept in an unfamiliar setting.
- What If questions (4.6) change one condition of a known problem to test whether the student understands the structure.

## Motivation: self-determination theory

**Claim.** People sustain an activity when it supports their sense of autonomy (choice), competence (growing ability) and relatedness (connection). Rewards perceived as controlling can reduce intrinsic motivation; informational feedback tends not to.

**Evidence.** Moderate to strong for the basic framework [23]. Deci, Koestner and Ryan's meta-analysis found that expected tangible rewards tied to doing a task reduced later free-choice interest, while positive informational feedback did not [22]. Gamification evidence is mixed: Sailer and Homner's meta-analysis reports small to medium positive effects with large variation [56], while Hanus and Fox found that a badge-and-leaderboard course produced lower intrinsic motivation and exam scores over a semester than a plain course [29].

**Why Emerald's progression avoids certain mechanics.**
- **No scarcity.** The shop (2.48) sells only cosmetics earned through study. No timed offers, limited stock or countdowns, which press for action through fear of missing out rather than choice.
- **No loss-aversion streak punishment.** Losses tend to weigh more than equal gains [31]. A streak that resets to zero, or a "streak freeze" to buy, turns a rest day into a loss and can push studying for the counter rather than for learning. Emerald may show study history, but missing a day costs nothing and no message frames a break as failure (2.49).
- **No variable-ratio rewards.** Unpredictable rewards such as loot boxes and random drops sustain checking behaviour without regard to learning. Emerald's rewards are fixed, announced in advance, and tied to evidence of learning rather than time in the app (2.45, 2.48).
- **Anti-farming caps.** XP from repeated easy actions is capped so the numbers cannot be inflated without learning (2.45).

**Emerald decisions.**
- Autonomy: quests are suggestions that can be edited or dismissed (2.49); Home is configurable (2.50); the student picks session length (3.21).
- Competence: mastery levels state what evidence produced them; rank (2.46) is kept separate from mastery so a high rank never implies mastery.
- Relatedness: Emerald is single-user with no leaderboards. Relatedness comes from the tutor's respectful tone and from a Portfolio (3.19) of the student's own work.

## Elaborative encoding and schema formation

**Claim.** Information processed for meaning and linked to what is already known is remembered better. Expertise involves organised knowledge structures (schemas) that group problems by underlying principle rather than surface features.

**Evidence.** Moderate to strong. Craik and Lockhart's levels-of-processing framework [20] is influential though criticised for defining "depth" circularly. Chi, Feltovich and Glaser found that physics experts sorted problems by principle (for example, conservation of energy) while novices sorted by surface features (for example, inclined planes) [17]. Limits: building links is not enough on its own. Karpicke and Blunt found retrieval practice beat concept mapping, even on concept-mapping tests [35], and Nesbit and Adesope's meta-analysis found concept maps help but with modest, variable effects [43].

**Emerald decisions.**
- The knowledge graph (2.37, 2.41) records typed edges such as "is a special case of" or "is used to derive", each with an explanation (4.1).
- Concept DNA (4.6) shows what a concept is built from.
- Graph links feed retrieval: the student is asked to state or explain a connection before it is revealed. Viewing the graph does not raise mastery.

## Analogical reasoning and the Bridge Builder

**Claim.** An analogy helps when the learner maps relations between two domains (A causes B in one, X causes Y in the other), not surface resemblance. People rarely notice useful analogies by themselves.

**Evidence.** Moderate to strong. Gentner's structure-mapping theory states that good analogies preserve systems of relations [27]. Gick and Holyoak found spontaneous analogical transfer was low but rose sharply with a hint to use the earlier story [28]. Alfieri and colleagues' meta-analysis found that comparing cases side by side improves learning more than studying them one at a time [3]. Limits: a poor analogy can import false inferences.

**Emerald decisions (Bridge Builder, 4.4).**
- Every analogy lists which elements correspond (for example, voltage to pressure, current to flow rate) and which relations carry over.
- Every analogy states where it breaks down.
- The student is asked to complete part of the mapping before seeing all of it.
- Comparisons are shown side by side, not one after the other.

## Dual coding and multimedia learning

**Claim.** People learn more from well-designed words and pictures together than from words alone. Design principles reduce wasted processing: remove decoration (coherence), highlight what matters (signalling), place labels next to what they describe (spatial contiguity), and let learners control the pace (segmenting).

**Evidence.** Moderate to strong in short laboratory studies [40, 41]; Clark and Paivio describe the dual coding background [18]. Ainsworth notes that multiple representations help only when learners can translate between them, and otherwise add load [2]. Asking learners to predict before seeing an outcome improves learning from demonstrations [21] and can work through surprise when the prediction is wrong [9]. Limits: most multimedia studies use short lessons and immediate tests. This is not evidence for matching instruction to "visual learners" (see below).

**Emerald decisions.**
- Predict before reveal in the Lab: the Prediction Lab (3.10) asks for a prediction (a sketch, value or direction) before running a simulation, then compares.
- Lab renderers (2.27–2.32) label quantities on the plot itself and avoid decorative animation.
- Concept Translator (4.3) shows one concept as an equation, a graph, a circuit or code, with highlighting that links matching parts.
- Simulations can be stepped (2.33).

## Knowledge tracing and the learner model

**Claim.** A probabilistic model can estimate whether a learner has mastered a skill from their sequence of right and wrong answers, allowing for lucky guesses and careless slips.

**Evidence.** Moderate. Bayesian Knowledge Tracing (BKT) models each skill as known or not known, with four parameters: prior knowledge, learning rate, guess and slip [19]. It is interpretable and has been used in tutoring systems for decades. Pelánek's overview compares BKT with logistic models, including item response theory (IRT), and Elo-style ratings [48]. Logistic models and Elo often predict as well or better and handle item difficulty more naturally; BKT parameters can be hard to estimate from little data. No model is reliable from a handful of answers.

**Emerald decisions (2.38).**
- A BKT-style model, chosen because each estimate can be explained ("3 correct of 4, last one 9 days ago").
- Each estimate carries an evidence count and an uncertainty range.
- Unassessed is not weak: a concept with no evidence shows as Unexplored, never as a weakness, and does not lower readiness as if the student had failed it.
- Item difficulty may later be handled with an Elo-style adjustment if BKT proves too coarse.
- The student can inspect, correct, export and delete the data (2.44).

## FSRS for flashcard scheduling

**Claim.** A memory model fitted to a learner's review history can schedule each card near the point where recall probability falls to a chosen target, reducing reviews for a given retention.

**Evidence.** Moderate, mostly from large-scale data rather than controlled experiments. FSRS models each card's difficulty, stability (the interval at which recall probability is 90%) and retrievability (current recall probability) [44]. It builds on work by Ye and colleagues on optimal spaced repetition scheduling [63]. The open srs-benchmark, which tests on about 10,000 Anki review collections, reports that FSRS predicts recall more accurately than SM-2-based baselines on log loss and calibration [45]. Limits: the benchmark measures prediction accuracy, not exam results. Most of the work comes from one open-source community. Benefits assume reviews are honest.

**Emerald decisions (1.11).**
- FSRS through ts-fsrs, with interval previews on each grade button so the consequence of a rating is visible.
- Overdue cards are rescheduled from their actual retrievability. Coming back after a break shows a manageable queue with no penalty message.
- A target retention setting may be exposed later, with the trade-off (more reviews for higher retention) stated.

## What we do not claim

- **No learning-styles matching.** Emerald does not sort the student into "visual", "auditory" or "kinaesthetic" and adapt to it. Pashler and colleagues found no adequate evidence that matching instruction to a preferred style improves learning [47]. Emerald offers multiple representations because they help most learners with technical material.
- **No unsupported dopamine claims.** Emerald does not say that its rewards, animations or progress bars "release dopamine" or "hack your brain". Neurochemistry is not used to justify any feature.
- **No diagnosis.** Emerald does not diagnose or screen for ADHD, dyslexia, anxiety or any other condition, and features are not described as treatments. Focus tools are study aids.
- **More connections alone do not guarantee learning.** A denser knowledge graph is not a measure of understanding. Links help when they are retrieved, explained and used [35, 43].
- **Readiness estimates are uncertain and never guarantee grades.** Readiness (2.43) is an estimate from limited evidence, shown with its uncertainty. It cannot see the exam, the marking or the student's state on the day.
- **Effect sizes are not promises.** The numbers above are averages from other people in other settings.
- **AI explanations are not verified facts.** Tutor output is cited to the student's own sources where possible and can be wrong.

## References

1. Adesope, O. O., Trevisan, D. A., & Sundararajan, N. (2017). Rethinking the use of tests: A meta-analysis of practice testing. *Review of Educational Research*, 87(3), 659–701. https://doi.org/10.3102/0034654316689306
2. Ainsworth, S. (2006). DeFT: A conceptual framework for considering learning with multiple representations. *Learning and Instruction*, 16(3), 183–198. https://doi.org/10.1016/j.learninstruc.2006.03.001
3. Alfieri, L., Nokes-Malach, T. J., & Schunn, C. D. (2013). Learning through case comparisons: A meta-analytic review. *Educational Psychologist*, 48(2), 87–113. https://doi.org/10.1080/00461520.2013.775712
4. Barnett, S. M., & Ceci, S. J. (2002). When and where do we apply what we learn? A taxonomy for far transfer. *Psychological Bulletin*, 128(4), 612–637. https://doi.org/10.1037/0033-2909.128.4.612
5. Bisra, K., Liu, Q., Nesbit, J. C., Salimi, F., & Winne, P. H. (2018). Inducing self-explanation: A meta-analysis. *Educational Psychology Review*, 30(3), 703–725. https://doi.org/10.1007/s10648-018-9434-x
6. Bjork, R. A. (1994). Memory and metamemory considerations in the training of human beings. In J. Metcalfe & A. Shimamura (Eds.), *Metacognition: Knowing about knowing* (pp. 185–205). MIT Press.
7. Bjork, E. L., & Bjork, R. A. (2011). Making things hard on yourself, but in a good way: Creating desirable difficulties to enhance learning. In M. A. Gernsbacher, R. W. Pew, L. M. Hough, & J. R. Pomerantz (Eds.), *Psychology and the real world* (pp. 56–64). Worth Publishers.
8. Bloom, B. S. (1984). The 2 sigma problem: The search for methods of group instruction as effective as one-to-one tutoring. *Educational Researcher*, 13(6), 4–16. https://doi.org/10.3102/0013189X013006004
9. Brod, G., Hasselhorn, M., & Bunge, S. A. (2018). When generating a prediction boosts learning: The element of surprise. *Learning and Instruction*, 55, 22–31. https://doi.org/10.1016/j.learninstruc.2018.01.013
10. Brunmair, M., & Richter, T. (2019). Similarity matters: A meta-analysis of interleaved learning and its moderators. *Psychological Bulletin*, 145(11), 1029–1052. https://doi.org/10.1037/bul0000209
11. Butler, A. C. (2010). Repeated testing produces superior transfer of learning relative to repeated studying. *Journal of Experimental Psychology: Learning, Memory, and Cognition*, 36(5), 1118–1133. https://doi.org/10.1037/a0019902
12. Butterfield, B., & Metcalfe, J. (2001). Errors committed with high confidence are hypercorrected. *Journal of Experimental Psychology: Learning, Memory, and Cognition*, 27(6), 1491–1494. https://doi.org/10.1037/0278-7393.27.6.1491
13. Cepeda, N. J., Pashler, H., Vul, E., Wixted, J. T., & Rohrer, D. (2006). Distributed practice in verbal recall tasks: A review and quantitative synthesis. *Psychological Bulletin*, 132(3), 354–380. https://doi.org/10.1037/0033-2909.132.3.354
14. Cepeda, N. J., Vul, E., Rohrer, D., Wixted, J. T., & Pashler, H. (2008). Spacing effects in learning: A temporal ridgeline of optimal retention. *Psychological Science*, 19(11), 1095–1102. https://doi.org/10.1111/j.1467-9280.2008.02209.x
15. Chi, M. T. H., Bassok, M., Lewis, M. W., Reimann, P., & Glaser, R. (1989). Self-explanations: How students study and use examples in learning to solve problems. *Cognitive Science*, 13(2), 145–182. https://doi.org/10.1207/s15516709cog1302_1
16. Chi, M. T. H., de Leeuw, N., Chiu, M.-H., & LaVancher, C. (1994). Eliciting self-explanations improves understanding. *Cognitive Science*, 18(3), 439–477. https://doi.org/10.1207/s15516709cog1803_3
17. Chi, M. T. H., Feltovich, P. J., & Glaser, R. (1981). Categorization and representation of physics problems by experts and novices. *Cognitive Science*, 5(2), 121–152. https://doi.org/10.1207/s15516709cog0502_2
18. Clark, J. M., & Paivio, A. (1991). Dual coding theory and education. *Educational Psychology Review*, 3(3), 149–210. https://doi.org/10.1007/BF01320076
19. Corbett, A. T., & Anderson, J. R. (1995). Knowledge tracing: Modeling the acquisition of procedural knowledge. *User Modeling and User-Adapted Interaction*, 4(4), 253–278. https://doi.org/10.1007/BF01099821
20. Craik, F. I. M., & Lockhart, R. S. (1972). Levels of processing: A framework for memory research. *Journal of Verbal Learning and Verbal Behavior*, 11(6), 671–684. https://doi.org/10.1016/S0022-5371(72)80001-X
21. Crouch, C. H., Fagen, A. P., Callan, J. P., & Mazur, E. (2004). Classroom demonstrations: Learning tools or entertainment? *American Journal of Physics*, 72(6), 835–838. https://doi.org/10.1119/1.1707018
22. Deci, E. L., Koestner, R., & Ryan, R. M. (1999). A meta-analytic review of experiments examining the effects of extrinsic rewards on intrinsic motivation. *Psychological Bulletin*, 125(6), 627–668. https://doi.org/10.1037/0033-2909.125.6.627
23. Deci, E. L., & Ryan, R. M. (2000). The "what" and "why" of goal pursuits: Human needs and the self-determination of behavior. *Psychological Inquiry*, 11(4), 227–268. https://doi.org/10.1207/S15327965PLI1104_01
24. Dunlosky, J., & Rawson, K. A. (2012). Overconfidence produces underachievement: Inaccurate self evaluations undermine students' learning and retention. *Learning and Instruction*, 22(4), 271–280. https://doi.org/10.1016/j.learninstruc.2011.08.003
25. Dunlosky, J., Rawson, K. A., Marsh, E. J., Nathan, M. J., & Willingham, D. T. (2013). Improving students' learning with effective learning techniques: Promising directions from cognitive and educational psychology. *Psychological Science in the Public Interest*, 14(1), 4–58. https://doi.org/10.1177/1529100612453266
26. Flavell, J. H. (1979). Metacognition and cognitive monitoring: A new area of cognitive-developmental inquiry. *American Psychologist*, 34(10), 906–911. https://doi.org/10.1037/0003-066X.34.10.906
27. Gentner, D. (1983). Structure-mapping: A theoretical framework for analogy. *Cognitive Science*, 7(2), 155–170. https://doi.org/10.1207/s15516709cog0702_3
28. Gick, M. L., & Holyoak, K. J. (1980). Analogical problem solving. *Cognitive Psychology*, 12(3), 306–355. https://doi.org/10.1016/0010-0285(80)90013-4
29. Hanus, M. D., & Fox, J. (2015). Assessing the effects of gamification in the classroom: A longitudinal study on intrinsic motivation, social comparison, satisfaction, effort, and academic performance. *Computers & Education*, 80, 152–161. https://doi.org/10.1016/j.compedu.2014.08.019
30. Hmelo-Silver, C. E., Duncan, R. G., & Chinn, C. A. (2007). Scaffolding and achievement in problem-based and inquiry learning: A response to Kirschner, Sweller, and Clark (2006). *Educational Psychologist*, 42(2), 99–107. https://doi.org/10.1080/00461520701263368
31. Kahneman, D., & Tversky, A. (1979). Prospect theory: An analysis of decision under risk. *Econometrica*, 47(2), 263–291. https://doi.org/10.2307/1914185
32. Kalyuga, S., Ayres, P., Chandler, P., & Sweller, J. (2003). The expertise reversal effect. *Educational Psychologist*, 38(1), 23–31. https://doi.org/10.1207/S15326985EP3801_4
33. Kapur, M. (2008). Productive failure. *Cognition and Instruction*, 26(3), 379–424. https://doi.org/10.1080/07370000802212669
34. Kapur, M. (2016). Examining productive failure, productive success, unproductive failure, and unproductive success in learning. *Educational Psychologist*, 51(2), 289–299. https://doi.org/10.1080/00461520.2016.1155457
35. Karpicke, J. D., & Blunt, J. R. (2011). Retrieval practice produces more learning than elaborative studying with concept mapping. *Science*, 331(6018), 772–775. https://doi.org/10.1126/science.1199327
36. Kirschner, P. A., Sweller, J., & Clark, R. E. (2006). Why minimal guidance during instruction does not work: An analysis of the failure of constructivist, discovery, problem-based, experiential, and inquiry-based teaching. *Educational Psychologist*, 41(2), 75–86. https://doi.org/10.1207/s15326985ep4102_1
37. Koriat, A., & Bjork, R. A. (2005). Illusions of competence in monitoring one's knowledge during study. *Journal of Experimental Psychology: Learning, Memory, and Cognition*, 31(2), 187–194. https://doi.org/10.1037/0278-7393.31.2.187
38. Kornell, N., & Bjork, R. A. (2008). Learning concepts and categories: Is spacing the "enemy of induction"? *Psychological Science*, 19(6), 585–592. https://doi.org/10.1111/j.1467-9280.2008.02127.x
39. Kulik, C.-L. C., Kulik, J. A., & Bangert-Drowns, R. L. (1990). Effectiveness of mastery learning programs: A meta-analysis. *Review of Educational Research*, 60(2), 265–299. https://doi.org/10.3102/00346543060002265
40. Mayer, R. E. (2020). *Multimedia learning* (3rd ed.). Cambridge University Press. https://doi.org/10.1017/9781316941355
41. Mayer, R. E., & Moreno, R. (2003). Nine ways to reduce cognitive load in multimedia learning. *Educational Psychologist*, 38(1), 43–52. https://doi.org/10.1207/S15326985EP3801_6
42. Metcalfe, J. (2017). Learning from errors. *Annual Review of Psychology*, 68, 465–489. https://doi.org/10.1146/annurev-psych-010416-044022
43. Nesbit, J. C., & Adesope, O. O. (2006). Learning with concept and knowledge maps: A meta-analysis. *Review of Educational Research*, 76(3), 413–448. https://doi.org/10.3102/00346543076003413
44. Open Spaced Repetition (J. Ye and contributors). The Algorithm (FSRS v1 to FSRS-7). awesome-fsrs wiki, GitHub. https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm
45. Open Spaced Repetition. srs-benchmark: A benchmark for spaced repetition schedulers and algorithms. GitHub. https://github.com/open-spaced-repetition/srs-benchmark
46. Pan, S. C., & Rickard, T. C. (2018). Transfer of test-enhanced learning: Meta-analytic review and synthesis. *Psychological Bulletin*, 144(7), 710–756. https://doi.org/10.1037/bul0000151
47. Pashler, H., McDaniel, M., Rohrer, D., & Bjork, R. (2008). Learning styles: Concepts and evidence. *Psychological Science in the Public Interest*, 9(3), 105–119. https://doi.org/10.1111/j.1539-6053.2009.01038.x
48. Pelánek, R. (2017). Bayesian knowledge tracing, logistic models, and beyond: An overview of learner modeling techniques. *User Modeling and User-Adapted Interaction*, 27(3–5), 313–350. https://doi.org/10.1007/s11257-017-9193-2
49. Pressley, M., McDaniel, M. A., Turnure, J. E., Wood, E., & Ahmad, M. (1987). Generation and precision of elaboration: Effects on intentional and incidental learning. *Journal of Experimental Psychology: Learning, Memory, and Cognition*, 13(2), 291–300. https://doi.org/10.1037/0278-7393.13.2.291
50. Rawson, K. A., & Dunlosky, J. (2011). Optimizing schedules of retrieval practice for durable and efficient learning: How much is enough? *Journal of Experimental Psychology: General*, 140(3), 283–302. https://doi.org/10.1037/a0023956
51. Renkl, A. (2014). Toward an instructionally oriented theory of example-based learning. *Cognitive Science*, 38(1), 1–37. https://doi.org/10.1111/cogs.12086
52. Roediger, H. L., & Karpicke, J. D. (2006). Test-enhanced learning: Taking memory tests improves long-term retention. *Psychological Science*, 17(3), 249–255. https://doi.org/10.1111/j.1467-9280.2006.01693.x
53. Rohrer, D., Dedrick, R. F., Hartwig, M. K., & Cheung, C.-N. (2020). A randomized controlled trial of interleaved mathematics practice. *Journal of Educational Psychology*, 112(1), 40–52. https://doi.org/10.1037/edu0000367
54. Rohrer, D., & Taylor, K. (2007). The shuffling of mathematics problems improves learning. *Instructional Science*, 35(6), 481–498. https://doi.org/10.1007/s11251-007-9015-8
55. Rowland, C. A. (2014). The effect of testing versus restudy on retention: A meta-analytic review of the testing effect. *Psychological Bulletin*, 140(6), 1432–1463. https://doi.org/10.1037/a0037559
56. Sailer, M., & Homner, L. (2020). The gamification of learning: A meta-analysis. *Educational Psychology Review*, 32(1), 77–112. https://doi.org/10.1007/s10648-019-09498-w
57. Sinha, T., & Kapur, M. (2021). When problem solving followed by instruction works: Evidence for productive failure. *Review of Educational Research*, 91(5), 761–798. https://doi.org/10.3102/00346543211019105
58. Slavin, R. E. (1987). Mastery learning reconsidered. *Review of Educational Research*, 57(2), 175–213. https://doi.org/10.3102/00346543057002175
59. Sweller, J. (1988). Cognitive load during problem solving: Effects on learning. *Cognitive Science*, 12(2), 257–285. https://doi.org/10.1207/s15516709cog1202_4
60. Sweller, J., & Cooper, G. A. (1985). The use of worked examples as a substitute for problem solving in learning algebra. *Cognition and Instruction*, 2(1), 59–89. https://doi.org/10.1207/s1532690xci0201_3
61. Sweller, J., van Merriënboer, J. J. G., & Paas, F. G. W. C. (1998). Cognitive architecture and instructional design. *Educational Psychology Review*, 10(3), 251–296. https://doi.org/10.1023/A:1022193728205
62. VanLehn, K. (2011). The relative effectiveness of human tutoring, intelligent tutoring systems, and other tutoring systems. *Educational Psychologist*, 46(4), 197–221. https://doi.org/10.1080/00461520.2011.611369
63. Ye, J., Su, J., & Cao, Y. (2022). A stochastic shortest path algorithm for optimizing spaced repetition scheduling. In *Proceedings of the 28th ACM SIGKDD Conference on Knowledge Discovery and Data Mining* (pp. 4381–4390). https://doi.org/10.1145/3534678.3539081

All journal references above were checked against Crossref DOI records or publisher pages in December 2026. The two book chapters (6, 7) and the two GitHub sources (44, 45) were checked against the authors' or maintainers' own pages.

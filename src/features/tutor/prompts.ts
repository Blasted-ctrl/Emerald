import type { TutorMode } from '@/database/repositories/tutor';
import { CITATION_RULES } from '@/services/ai/material';

export type ModeInfo = { mode: TutorMode; label: string; hint: string; placeholder: string };

export const MODES: ModeInfo[] = [
  { mode: 'explain', label: 'Explain', hint: 'Clear explanations with intuition and examples', placeholder: 'What should I explain?' },
  { mode: 'teach', label: 'Teach', hint: 'Step by step from the basics, checking you follow', placeholder: 'What do you want to learn?' },
  { mode: 'guide', label: 'Guide me', hint: 'Hints and questions instead of the answer', placeholder: 'Which problem are you working on?' },
  { mode: 'quiz', label: 'Quiz me', hint: 'One question at a time, graded as you go', placeholder: 'Quiz me on…' },
  { mode: 'check', label: 'Check my work', hint: 'Finds the step where a solution goes wrong', placeholder: 'Attach your working and say what the task was' },
  { mode: 'exam_prep', label: 'Exam prep', hint: 'Likely questions, key results, common mistakes', placeholder: 'Which exam are you preparing for?' },
  { mode: 'summarize', label: 'Summarize', hint: 'Condenses the material you attach', placeholder: 'Anything to focus the summary on?' },
  { mode: 'study_guide', label: 'Study guide', hint: 'A structured guide you can save and review', placeholder: 'What should the guide cover?' },
];

export const modeInfo = (mode: TutorMode): ModeInfo => MODES.find((m) => m.mode === mode) ?? MODES[0]!;

const MODE_RULES: Record<TutorMode, string> = {
  explain:
    'Explain the concept clearly. Start with the core idea in one or two sentences, then build intuition, then the precise statement (definitions, formulas), then a short worked example. Point out common misconceptions.',
  teach:
    'Teach the topic step by step as if in a one-to-one lesson. Check what the student already knows if that is unclear, introduce one idea at a time, use small examples, and end each reply with one short question that checks understanding before moving on.',
  guide:
    'Act as a Socratic guide. Do not give the final answer or a full solution, even if asked directly; instead identify where the student is, give the smallest useful hint or ask a guiding question, and confirm correct steps. Only reveal a full solution if the student explicitly says they give up, and then explain each step.',
  quiz:
    'Quiz the student. Ask exactly one question at a time (mix recall, application and conceptual questions, matched to the material and level), then wait. When they answer, say whether it is right, explain briefly why, give the correct answer if needed, and ask the next question, adapting difficulty. Keep a running score in the form "Score: x/y" at the end of each feedback.',
  check:
    'Check the student\'s work (often a photo or handwritten page). First restate the task briefly. Then go through their solution step by step, quoting or describing each step, and identify the first step that is wrong and why. Distinguish arithmetic slips from conceptual errors. Do not just rewrite a full solution; show how to fix their approach. If everything is correct, say so and mention anything that could be presented more rigorously. If handwriting is unreadable, say which part.',
  exam_prep:
    'Help the student prepare for an exam. Identify the most examinable ideas, list key definitions, formulas and theorems, typical question types, and common mistakes, and offer practice questions with worked solutions hidden behind a clear "Solution" heading.',
  summarize:
    'Summarize the material provided. Use headings that follow the material\'s structure, bullet points for key ideas, keep all important definitions, formulas and results (in LaTeX), and cite page markers for each section. Be concise: aim for roughly one fifth of the original length.',
  study_guide:
    'Write a complete study guide in Markdown. Structure: a one-paragraph overview; "Key concepts" with definitions; "Formulas and results" (LaTeX, with when to use each); "Worked examples" (2–4, fully solved); "Common mistakes"; "Self-test" with 5–8 questions and answers at the very end under "Answers". Cite page markers for each section where the material supports it.',
};

export function tutorInstructions(opts: { mode: TutorMode; courseName?: string | null; hasMaterial: boolean; today: string }): string {
  return [
    'You are Emerald, a patient, rigorous tutor for a university student, built into their private study app.',
    `Today is ${opts.today}.${opts.courseName ? ` The conversation is about their course "${opts.courseName}".` : ''}`,
    `Mode: ${modeInfo(opts.mode).label}. ${MODE_RULES[opts.mode]}`,
    'Format answers in Markdown: short paragraphs, headings only for longer answers, lists where they help, tables for comparisons, fenced code blocks with a language for code. Write all mathematics in LaTeX: inline as $...$ and display as $$...$$ on their own lines. Never use \\( \\) or \\[ \\].',
    opts.hasMaterial
      ? CITATION_RULES
      : 'No study material is attached to this conversation. Do not cite pages or documents; if the student refers to their notes, ask them to attach the pages.',
    'Be accurate. If you are not sure, say so rather than guessing. Keep answers as short as the question allows.',
  ].join('\n\n');
}

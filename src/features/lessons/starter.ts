import { LESSON_SCHEMA_VERSION, type LessonContent } from './schema';

/**
 * A complete example lesson that ships with the app, so lessons can be tried
 * without writing one or connecting an AI server. It uses every block type.
 */
export const STARTER_LESSON: { title: string; summary: string; content: LessonContent } = {
  title: 'Resonance in a series RLC circuit',
  summary: 'Predict, then explain, where a series RLC circuit responds most strongly, and compute its resonant frequency.',
  content: {
    version: LESSON_SCHEMA_VERSION,
    blocks: [
      {
        id: 'predict',
        type: 'prediction',
        prompt: 'A series RLC circuit is driven by a sine wave whose frequency you can sweep. As the frequency rises from very low to very high, what does the current amplitude do?',
        options: ['It rises steadily', 'It falls steadily', 'It rises to a peak, then falls', 'It stays the same'],
        correctIndex: 2,
        reveal:
          'It peaks. At low frequency the capacitor blocks the current; at high frequency the inductor does. In between, their reactances cancel and only $R$ limits the current.',
      },
      {
        id: 'explain',
        type: 'explanation',
        title: 'Why the reactances cancel',
        body:
          'The impedance of the series circuit is\n\n$$Z = R + j\\left(\\omega L - \\frac{1}{\\omega C}\\right).$$\n\nThe inductor\'s reactance $\\omega L$ grows with frequency and the capacitor\'s $1/(\\omega C)$ shrinks. They are equal at one angular frequency, where the imaginary part vanishes and $|Z| = R$ is smallest:\n\n$$\\omega_0 = \\frac{1}{\\sqrt{LC}}.$$',
      },
      {
        id: 'example',
        type: 'worked_example',
        problem: 'Find the resonant frequency $f_0$ in hertz for $L = 10\\,\\text{mH}$ and $C = 1\\,\\mu\\text{F}$.',
        steps: [
          'Write the condition: $\\omega_0 = 1/\\sqrt{LC}$.',
          'Substitute: $LC = (10^{-2})(10^{-6}) = 10^{-8}\\,\\text{s}^2$, so $\\sqrt{LC} = 10^{-4}\\,\\text{s}$.',
          'So $\\omega_0 = 10^{4}\\,\\text{rad/s}$.',
          'Convert to hertz: $f_0 = \\omega_0 / 2\\pi \\approx 1592\\,\\text{Hz}$.',
        ],
        answer: '$f_0 \\approx 1.59\\,\\text{kHz}$',
      },
      {
        id: 'check-number',
        type: 'check',
        question: 'With $L = 1\\,\\text{H}$ and $C = 1\\,\\mu\\text{F}$, what is $\\omega_0$ in rad/s?',
        format: 'numeric',
        options: [],
        correctIndex: null,
        answer: 1000,
        tolerance: 1,
        unit: 'rad/s',
        accepted: [],
        explanation: '$\\omega_0 = 1/\\sqrt{1 \\times 10^{-6}} = 1/10^{-3} = 1000\\,\\text{rad/s}$.',
        hint: 'Take the square root of $LC$ before inverting, and keep $\\omega$ in rad/s (no $2\\pi$).',
      },
      {
        id: 'check-choice',
        type: 'check',
        question: 'At resonance, what limits the current amplitude?',
        format: 'choice',
        options: ['The inductance $L$', 'The capacitance $C$', 'The resistance $R$', 'Nothing: it is infinite'],
        correctIndex: 2,
        answer: null,
        tolerance: null,
        unit: '',
        accepted: [],
        explanation: 'The reactances cancel, so $|Z| = R$ and the current amplitude is $V/R$.',
        hint: 'Write $|Z|$ at the frequency where $\\omega L = 1/(\\omega C)$.',
      },
      {
        id: 'lab',
        type: 'lab',
        entryId: 'rlc-circuit',
        savedId: null,
        prompt: 'Change $R$ while keeping $L$ and $C$ fixed. Does the resonant frequency move? What happens to the sharpness of the response?',
      },
      {
        id: 'recall',
        type: 'recall',
        prompt: 'Without looking: the resonant angular frequency of a series RLC circuit.',
        answer: '$\\omega_0 = 1/\\sqrt{LC}$, independent of $R$.',
      },
      {
        id: 'reflect',
        type: 'reflection',
        prompt: 'Where did your first prediction come from, and what would you now say to someone who made the opposite one?',
      },
    ],
  },
};

import type { ChoiceItem, DrillCategory, DrillItem, EstimateItem, NumericItem } from './types';

/**
 * Mathematical literacy: reading notation, translating words into
 * equations, units, equivalent forms, operator precedence, estimation and
 * reading graphs. Fixed items plus graph items generated from a seed, all
 * checked on the device.
 */

export const LITERACY_CATEGORIES: readonly DrillCategory[] = [
  { id: 'notation', label: 'Reading notation', description: 'Sums, products, subscripts, superscripts, matrices', topicName: 'Mathematical notation' },
  { id: 'translate', label: 'Words to equations', description: 'Turn a sentence into maths', topicName: 'Mathematical modelling' },
  { id: 'units', label: 'Units', description: 'Conversions and dimensional checks', topicName: 'Units' },
  { id: 'equivalence', label: 'Equivalent forms', description: 'Which expressions are equal', topicName: 'Algebra' },
  { id: 'operators', label: 'Operators and order', description: 'Precedence, powers, signs', topicName: 'Algebra' },
  { id: 'estimation', label: 'Estimation', description: 'Order-of-magnitude answers', topicName: 'Estimation' },
  { id: 'graphs', label: 'Reading graphs', description: 'Slopes, intercepts, areas, minima, half-lives', topicName: 'Graphs' },
];

const choice = (id: string, category: string, prompt: string, options: string[], answer: number, explanation: string): ChoiceItem => ({
  id,
  kind: 'choice',
  category,
  prompt,
  options,
  answer,
  explanation,
});
const num = (id: string, category: string, prompt: string, answer: number, explanation: string, tolerance = 1e-9, unit?: string): NumericItem => ({
  id,
  kind: 'numeric',
  category,
  prompt,
  answer,
  tolerance,
  explanation,
  ...(unit ? { unit } : {}),
});
const est = (id: string, prompt: string, answer: number, unit: string, explanation: string, factor = 3): EstimateItem => ({
  id,
  kind: 'estimate',
  category: 'estimation',
  prompt,
  answer,
  factor,
  unit,
  explanation,
});

export const LITERACY_ITEMS: readonly DrillItem[] = [
  // Reading notation
  num('not-1', 'notation', 'Evaluate $\\sum_{i=1}^{4} i^2$.', 30, '$1 + 4 + 9 + 16 = 30$.'),
  num('not-2', 'notation', 'Evaluate $\\prod_{k=1}^{4} k$.', 24, 'The product $1\\cdot2\\cdot3\\cdot4 = 4! = 24$.'),
  num('not-3', 'notation', 'Evaluate $\\sum_{n=0}^{3} 2^n$.', 15, '$1 + 2 + 4 + 8 = 15$. The sum starts at $n = 0$.'),
  num('not-4', 'notation', 'For $A = \\begin{pmatrix} 2 & 5 \\\\ 7 & 1 \\end{pmatrix}$, what is $a_{21}$?', 7, 'The first index is the row, the second the column: row 2, column 1.'),
  choice('not-5', 'notation', 'In $a_{ij}$, the entry of a matrix $A$, what does $i$ count?', ['The row', 'The column', 'A power', 'The number of entries'], 0, 'Row first, column second.'),
  choice('not-6', 'notation', 'In many machine-learning texts, what does $x^{(2)}$ mean?', ['$x$ squared', 'The second training example', 'The second derivative', 'Two times $x$'], 1, 'Parentheses in the superscript mark an index, not a power.'),
  choice('not-7', 'notation', 'What is $\\int_0^3 f(t)\\,dt$?', ['A function of $t$', 'A number; $t$ is only a dummy variable', 'A function of 3', 'The derivative of $f$ at 3'], 1, 'A definite integral with fixed limits is a number. Renaming $t$ changes nothing.'),
  choice('not-8', 'notation', 'What does $f^{-1}(x)$ usually mean?', ['$1/f(x)$', 'The inverse function of $f$', '$-f(x)$', 'The derivative of $f$'], 1, 'For functions, $^{-1}$ means the inverse. $1/f(x)$ is written $(f(x))^{-1}$.'),
  choice('not-9', 'notation', 'What does $\\sin^2 x$ mean?', ['$\\sin(\\sin x)$', '$(\\sin x)^2$', '$\\sin(x^2)$', '$2\\sin x$'], 1, 'A power written on the function name applies to the value.'),
  choice('not-10', 'notation', 'What does $\\frac{\\partial f}{\\partial x}$ tell you that $\\frac{df}{dx}$ does not?', ['Nothing, they are identical', '$f$ depends on other variables, held constant here', 'The second derivative', 'An approximation'], 1, 'A partial derivative changes one variable and holds the others fixed.'),
  num('not-11', 'notation', 'Evaluate $\\binom{5}{2}$.', 10, '$\\frac{5!}{2!\\,3!} = 10$ ways to choose 2 of 5.'),
  num('not-12', 'notation', 'Evaluate $\\lfloor 3.7 \\rfloor + \\lceil 1.2 \\rceil$.', 5, 'Floor rounds down to 3, ceiling rounds up to 2.'),
  choice('not-13', 'notation', 'What is $A^{\\mathsf T}$ for a matrix $A$?', ['The inverse', 'The transpose: rows become columns', 'The determinant', '$A$ to the power T'], 1, '$(A^{\\mathsf T})_{ij} = a_{ji}$.'),
  num('not-14', 'notation', 'Evaluate $|{-4}| + |3|$.', 7, 'Absolute values: $4 + 3$.'),
  // Words to equations
  choice('tr-1', 'translate', 'The rate of change of a population $P$ is proportional to its size.', ['$P = kt$', '$\\frac{dP}{dt} = kP$', '$\\frac{dP}{dt} = k$', '$P = k\\,\\frac{dP}{dt}$'], 1, '"Rate of change" is the derivative; "proportional to its size" is $k$ times $P$.'),
  choice('tr-2', 'translate', '$y$ is 3 less than twice $x$.', ['$y = 3 - 2x$', '$y = 2x - 3$', '$y = 2(x - 3)$', '$2y = x - 3$'], 1, '"Twice $x$" is $2x$; "3 less than" subtracts 3 from it.'),
  choice('tr-3', 'translate', 'The sum of a number and its square is 12.', ['$x + 2x = 12$', '$x + x^2 = 12$', '$(x + x)^2 = 12$', '$x^2 = 12 + x$'], 1, 'The number is $x$, its square $x^2$.'),
  choice('tr-4', 'translate', "A cooling object's temperature difference from the room ($T_a$) shrinks at a rate proportional to that difference.", ['$\\frac{dT}{dt} = -kT$', '$\\frac{dT}{dt} = -k(T - T_a)$', '$T = T_a - kt$', '$\\frac{dT}{dt} = k\\,T_a$'], 1, "Newton's law of cooling: the difference $T - T_a$ decays."),
  choice('tr-5', 'translate', '$x$ is at least 5 and less than 9.', ['$5 < x < 9$', '$5 \\le x < 9$', '$5 \\le x \\le 9$', '$5 < x \\le 9$'], 1, '"At least" includes 5; "less than" excludes 9.'),
  choice('tr-6', 'translate', 'A taxi costs a fixed fee of 20 plus 3 per kilometre.', ['$C = 23k$', '$C = 20 + 3k$', '$C = 3 + 20k$', '$C = 20k + 3k$'], 1, 'Fixed part plus a part proportional to distance.'),
  choice('tr-7', 'translate', 'Twice the sum of $a$ and $b$.', ['$2a + b$', '$2(a + b)$', '$a + 2b$', '$2ab$'], 1, '"The sum" is one quantity, so it goes in brackets before doubling.'),
  choice('tr-8', 'translate', 'The area of a circle grows with the square of its radius.', ['$A \\propto r$', '$A \\propto r^2$', '$A \\propto \\sqrt r$', '$A = 2r$'], 1, '"With the square of" means proportional to $r^2$.'),
  // Units
  num('un-1', 'units', 'Convert 72 km/h to m/s.', 20, '$72\\,000\\ \\text{m} / 3600\\ \\text{s} = 20$ m/s.', 0.01, 'm/s'),
  num('un-2', 'units', 'How many megajoules is 1 kWh?', 3.6, '$1000\\ \\text{W} \\times 3600\\ \\text{s} = 3.6 \\times 10^6$ J.', 0.001, 'MJ'),
  choice('un-3', 'units', 'What are the SI base units of force ($F = ma$)?', ['kg·m/s', 'kg·m/s²', 'kg·m²/s²', 'kg/s²'], 1, 'Mass times acceleration: kg times m/s².'),
  num('un-4', 'units', 'A current of 3 mA flows through 2 kΩ. What is the voltage across it?', 6, '$V = IR = 0.003 \\times 2000 = 6$ V.', 0.001, 'V'),
  num('un-5', 'units', 'How many litres is 250 mL?', 0.25, 'Milli means one thousandth.', 1e-6, 'L'),
  choice('un-6', 'units', 'What unit does the product $RC$ (ohms times farads) have?', ['Volts', 'Seconds', 'Amperes', 'Hertz'], 1, 'Ω·F = (V/A)(C/V) = C/A = s, which is why $RC$ is a time constant.'),
  num('un-7', 'units', 'How many seconds are in 0.5 hours?', 1800, '$0.5 \\times 3600$.', 1e-6, 's'),
  num('un-8', 'units', 'Express 5 cm² in m².', 0.0005, '1 cm² is $(10^{-2}\\ \\text{m})^2 = 10^{-4}$ m².', 1e-9, 'm²'),
  choice('un-9', 'units', 'Which equation has consistent units if $v$ is speed, $a$ acceleration, $t$ time and $x$ distance?', ['$v = a/t$', '$x = v t + \\tfrac12 a t^2$', '$v = x t$', '$x = a t$'], 1, 'Each term of $vt + \\tfrac12at^2$ is a distance.'),
  // Equivalent forms
  choice('eq-1', 'equivalence', 'Which equals $\\frac{1}{a} + \\frac{1}{b}$?', ['$\\frac{1}{a+b}$', '$\\frac{a+b}{ab}$', '$\\frac{2}{a+b}$', '$\\frac{1}{ab}$'], 1, 'Common denominator $ab$.'),
  choice('eq-2', 'equivalence', 'Which equals $(a + b)^2$?', ['$a^2 + b^2$', '$a^2 + 2ab + b^2$', '$2a + 2b$', '$a^2 + ab + b^2$'], 1, 'The cross term $2ab$ is the one most often lost.'),
  choice('eq-3', 'equivalence', 'Which equals $\\ln(ab)$ for positive $a, b$?', ['$\\ln a \\cdot \\ln b$', '$\\ln a + \\ln b$', '$a\\ln b$', '$\\ln(a + b)$'], 1, 'Logarithms turn products into sums.'),
  choice('eq-4', 'equivalence', 'Which equals $e^{a+b}$?', ['$e^a + e^b$', '$e^a e^b$', '$e^{ab}$', '$(e^a)^b$'], 1, 'Exponentials turn sums into products.'),
  choice('eq-5', 'equivalence', 'Which equals $\\sqrt{a^2}$ for any real $a$?', ['$a$', '$|a|$', '$\\pm a$', '$a^2$'], 1, 'The square root is never negative, so it is $|a|$.'),
  choice('eq-6', 'equivalence', 'For $x \\ne 1$, which equals $\\frac{x^2 - 1}{x - 1}$?', ['$x - 1$', '$x + 1$', '$x$', '$x^2$'], 1, '$x^2 - 1 = (x-1)(x+1)$.'),
  choice('eq-7', 'equivalence', 'Which equals $(x^a)^b$?', ['$x^{a+b}$', '$x^{ab}$', '$x^{a^b}$', '$x^a x^b$'], 1, 'Powers of powers multiply.'),
  num('eq-8', 'equivalence', 'Evaluate $\\log_2 8$.', 3, '$2^3 = 8$.'),
  // Operators and order
  num('op-1', 'operators', 'Evaluate $-3^2$.', -9, 'The power binds tighter than the minus: $-(3^2)$.'),
  num('op-2', 'operators', 'Evaluate $2^{3^2}$.', 512, 'Stacked powers go top down: $2^9$.'),
  num('op-3', 'operators', 'Evaluate $8 / 2 \\times 4$.', 16, 'Division and multiplication go left to right: $(8/2)\\times4$.'),
  num('op-4', 'operators', 'Evaluate $6 - 2 - 1$.', 3, 'Subtraction goes left to right: $(6-2)-1$.'),
  num('op-5', 'operators', 'Evaluate $(-2)^3$.', -8, 'An odd power keeps the sign.'),
  num('op-6', 'operators', 'Evaluate $10 \\bmod 3$.', 1, '$10 = 3\\cdot3 + 1$.'),
  num('op-7', 'operators', 'Evaluate $\\frac{4!}{3!}$.', 4, '$4! = 4\\cdot3!$.'),
  // Estimation
  est('es-1', 'About how many seconds are in a year?', 3.15e7, 's', '$365 \\times 24 \\times 3600 \\approx 3.2\\times10^7$.'),
  est('es-2', 'About how many times does a heart beat in an 80-year life?', 3e9, 'beats', '$70$ per minute $\\times 60 \\times 24 \\times 365 \\times 80 \\approx 3\\times10^9$.'),
  est('es-3', 'About what mass of air is in a room 4 m by 5 m by 3 m?', 72, 'kg', '60 m³ at about 1.2 kg/m³.'),
  est('es-4', 'About how much energy heats 1 L of water from 20 °C to 100 °C?', 3.35e5, 'J', '$4186 \\times 1 \\times 80 \\approx 3.3\\times10^5$ J.'),
  est('es-5', 'About how long does light take to travel 300 km?', 1e-3, 's', '$3\\times10^5\\ \\text{m} / 3\\times10^8\\ \\text{m/s} = 10^{-3}$ s.'),
  est('es-6', 'About how many bytes are in 3 minutes of uncompressed CD-quality stereo audio (44.1 kHz, 16-bit)?', 3.2e7, 'bytes', '$44\\,100 \\times 2 \\times 2 \\times 180 \\approx 3.2\\times10^7$.'),
  est('es-7', 'About how many clock cycles does a 3 GHz processor core run in one second?', 3e9, 'cycles', 'Giga means $10^9$.'),
  est('es-8', 'About how far does a person walk in one hour at an easy pace?', 5, 'km', 'Walking speed is around 5 km/h.', 2),
];

// ---- Generated graph items ---------------------------------------------------

/** Small seeded generator (mulberry32) so a session can be replayed exactly. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T,>(rand: () => number, list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
const sample = (f: (x: number) => number, from: number, to: number, n = 41) =>
  Array.from({ length: n }, (_, i) => {
    const x = from + ((to - from) * i) / (n - 1);
    return { x, y: f(x) };
  });

/** One graph item of a random kind, determined entirely by `rand`. */
export function graphItem(rand: () => number): NumericItem | ChoiceItem {
  const kind = pick(rand, ['slope', 'intercept', 'area', 'minimum', 'half-life', 'sign'] as const);
  switch (kind) {
    case 'slope': {
      const m = pick(rand, [-3, -2, -1, 1, 2, 3, 0.5, -0.5]);
      const c = pick(rand, [-2, -1, 0, 1, 2, 3]);
      const ys = [m * -4 + c, m * 4 + c];
      return {
        ...num(`g-slope-${m}-${c}`, 'graphs', 'What is the slope of this line?', m, `Rise over run: between $x = 0$ and $x = 2$, $y$ goes from ${c} to ${c + 2 * m}, a change of ${2 * m} over 2.`, 0.01),
        graph: { points: sample((x) => m * x + c, -4, 4, 2), xLabel: 'x', yLabel: 'y', xRange: [-4, 4], yRange: [Math.min(-6, ...ys), Math.max(6, ...ys)] },
      };
    }
    case 'intercept': {
      const m = pick(rand, [-2, -1, 1, 2, 0.5]);
      const c = pick(rand, [-3, -2, -1, 1, 2, 3, 4]);
      return {
        ...num(`g-int-${m}-${c}`, 'graphs', 'Where does this line cross the $y$-axis? Give the $y$ value.', c, `At $x = 0$ the line is at $y = ${c}$.`, 0.01),
        graph: { points: sample((x) => m * x + c, -4, 4, 2), xLabel: 'x', yLabel: 'y', xRange: [-4, 4], yRange: [-10, 10] },
      };
    }
    case 'area': {
      const v = pick(rand, [2, 3, 4, 5]);
      const t1 = pick(rand, [1, 2]);
      const t2 = t1 + pick(rand, [2, 3, 4]);
      const t3 = t2 + pick(rand, [1, 2]);
      const area = 0.5 * t1 * v + (t2 - t1) * v + 0.5 * (t3 - t2) * v;
      return {
        ...num(`g-area-${v}-${t1}-${t2}-${t3}`, 'graphs', 'This is a velocity–time graph (m/s against s). How far does the object travel?', area, `Distance is the area under the graph: two triangles and a rectangle, ${area} m.`, 0.01, 'm'),
        graph: {
          points: [
            { x: 0, y: 0 },
            { x: t1, y: v },
            { x: t2, y: v },
            { x: t3, y: 0 },
          ],
          xLabel: 't (s)',
          yLabel: 'v (m/s)',
          xRange: [0, t3 + 1],
          yRange: [0, v + 1],
        },
      };
    }
    case 'minimum': {
      const h = pick(rand, [-2, -1, 1, 2, 3]);
      const k = pick(rand, [-3, -1, 0, 1, 2]);
      return {
        ...num(`g-min-${h}-${k}`, 'graphs', 'At which $x$ is this curve lowest?', h, `The lowest point (the vertex) is at $x = ${h}$, where $y = ${k}$.`, 0.01),
        graph: { points: sample((x) => (x - h) ** 2 + k, h - 3, h + 3), xLabel: 'x', yLabel: 'y', xRange: [h - 3, h + 3], yRange: [k - 1, k + 9] },
      };
    }
    case 'half-life': {
      const T = pick(rand, [1, 2, 3, 4]);
      const a = pick(rand, [80, 100, 120]);
      return {
        ...num(`g-half-${T}-${a}`, 'graphs', 'This graph shows an amount decaying over time (hours). What is its half-life?', T, `The amount falls from ${a} to ${a / 2} after ${T} h.`, Math.max(0.25, T * 0.1), 'h'),
        graph: { points: sample((t) => a * 2 ** (-t / T), 0, T * 4), xLabel: 't (h)', yLabel: 'amount', xRange: [0, T * 4], yRange: [0, a * 1.1] },
      };
    }
    case 'sign': {
      const r1 = pick(rand, [-3, -2, -1]);
      const r2 = pick(rand, [1, 2, 3]);
      const up = rand() < 0.5;
      const f = (x: number) => (up ? 1 : -1) * 0.5 * (x - r1) * (x - r2);
      return {
        ...choice(
          `g-sign-${r1}-${r2}-${up ? 'u' : 'd'}`,
          'graphs',
          `On which interval is this function positive?`,
          [`$${r1} < x < ${r2}$`, `$x < ${r1}$ or $x > ${r2}$`, 'Everywhere', 'Nowhere'],
          up ? 1 : 0,
          `It crosses zero at $x = ${r1}$ and $x = ${r2}$ and opens ${up ? 'upwards, so it is positive outside the roots' : 'downwards, so it is positive between the roots'}.`,
        ),
        graph: { points: sample(f, r1 - 2, r2 + 2), xLabel: 'x', yLabel: 'y', xRange: [r1 - 2, r2 + 2], yRange: [-6, 6] },
      };
    }
  }
}

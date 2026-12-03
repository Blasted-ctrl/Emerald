import { CircleCheck, CircleX, Info } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, FormSheet, SegmentedControl, Text, TextField } from '@/components/ui';
import { checkEquivalence, describeEquivalence } from '@/features/lab/engines/expression';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, iconSize, iconStroke, radius, space } from '@/theme/tokens';

import { checkDerivative, checkSolutions } from './checks';
import { compareUnits } from './units';

type Mode = 'equivalent' | 'derivative' | 'solve' | 'units';
type Verdict = { tone: 'good' | 'bad' | 'neutral'; title: string; lines: string[] };

const fmt = (v: number) => (Number.isFinite(v) ? Number(v.toPrecision(6)).toString() : 'undefined');

function run(mode: Mode, a: string, b: string): Verdict {
  try {
    switch (mode) {
      case 'equivalent': {
        const r = checkEquivalence(a, b);
        return {
          tone: r.status === 'agree' ? 'good' : r.status === 'differ' ? 'bad' : 'neutral',
          title: r.status === 'agree' ? 'These agree' : r.status === 'differ' ? 'These are not equal' : 'No conclusion',
          lines: [describeEquivalence(r)],
        };
      }
      case 'derivative': {
        const r = checkDerivative(a, b);
        if (r.status === 'error') return { tone: 'neutral', title: 'Could not check', lines: [r.message] };
        if (r.status === 'agree') return { tone: 'good', title: 'The derivative matches', lines: [`Matched a numerical derivative at ${r.tested} points between −5 and 5. Strong evidence, not a proof.`] };
        if (r.status === 'undetermined') return { tone: 'neutral', title: 'No conclusion', lines: ['Too few points where the function is smooth and defined.'] };
        return {
          tone: 'bad',
          title: 'The derivative does not match',
          lines: [`At x = ${fmt(r.at)} the slope is about ${fmt(r.expected)}, but your derivative gives ${fmt(r.claimed)}.`, 'Check the chain rule, signs and powers.'],
        };
      }
      case 'solve': {
        const r = checkSolutions(a, b.split(/[,;\n]/));
        if (r.status === 'error') return { tone: 'neutral', title: 'Could not check', lines: [r.message] };
        const wrong = r.claimed.filter((c) => !c.ok);
        const lines = r.claimed.map((c) => (c.ok ? `${c.text}: satisfies the equation` : `${c.text}: does not satisfy it (the two sides differ by ${fmt(c.residual)})`));
        if (r.missed.length) lines.push(`Also a solution: ${r.variable} ≈ ${r.missed.map(fmt).join(', ')}`);
        lines.push(`Scanned ${r.variable} from ${r.range[0]} to ${r.range[1]}; roots outside that range or that only touch zero may not show.`);
        const good = !wrong.length && !r.missed.length && r.claimed.length > 0;
        return { tone: good ? 'good' : wrong.length || r.missed.length ? 'bad' : 'neutral', title: good ? 'All solutions found' : wrong.length ? 'A claimed solution is wrong' : r.missed.length ? 'A solution is missing' : 'Solutions found', lines };
      }
      case 'units': {
        const r = compareUnits(a, b);
        if (!r.ok) return { tone: 'neutral', title: 'Could not check', lines: [r.error] };
        if (!r.same) return { tone: 'bad', title: 'Different quantities', lines: [`${a} is ${r.a}; ${b} is ${r.b}.`] };
        return {
          tone: 'good',
          title: 'Same quantity',
          lines: [r.factor === 1 ? `Both are ${r.dims}.` : `Both are ${r.dims}. 1 ${a} = ${fmt(r.factor)} ${b}.`],
        };
      }
    }
  } catch (e) {
    return { tone: 'neutral', title: 'Could not check', lines: [(e as Error).message] };
  }
}

const FIELDS: Record<Mode, { a: string; aHint: string; b: string; bHint: string; intro: string }> = {
  equivalent: { a: 'Expression', aHint: '(x+1)^2', b: 'Your simplified form', bHint: 'x^2 + 2x + 1', intro: 'Compares the two at many sample points.' },
  derivative: { a: 'Function of x', aHint: 'sin(x^2)', b: 'Your derivative', bHint: '2x cos(x^2)', intro: 'Compares with a numerical derivative.' },
  solve: { a: 'Equation', aHint: 'x^2 - 5x + 6 = 0', b: 'Your solutions', bHint: '2, 3', intro: 'Substitutes each solution and scans for ones you missed.' },
  units: { a: 'Unit', aHint: 'kJ', b: 'Compared with', bHint: 'N m', intro: 'Reduces both to SI base units.' },
};

/** Numerical checks of the student's own working: evidence, never a proof. */
export function VerifyScreen() {
  const { colors } = useTheme();
  const [mode, setMode] = useState<Mode>('equivalent');
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const f = FIELDS[mode];
  const Icon = verdict?.tone === 'good' ? CircleCheck : verdict?.tone === 'bad' ? CircleX : Info;
  const toneColor = verdict?.tone === 'good' ? colors.positive : verdict?.tone === 'bad' ? colors.danger : colors.textSecondary;

  return (
    <FormSheet title="Check my maths" saveLabel="Done" onSave={() => undefined}>
      <SegmentedControl
        accessibilityLabel="What to check"
        value={mode}
        onChange={(m) => {
          setMode(m);
          setVerdict(null);
        }}
        options={[
          { value: 'equivalent', label: 'Equal?' },
          { value: 'derivative', label: 'Derivative' },
          { value: 'solve', label: 'Solutions' },
          { value: 'units', label: 'Units' },
        ]}
      />
      <Text variant="small" tone="secondary">
        {f.intro} Use * or a space for multiply, ^ for powers, and sqrt, sin, ln, exp, pi.
      </Text>
      <TextField label={f.a} value={a} onChangeText={setA} placeholder={f.aHint} autoCapitalize="none" autoCorrect={false} style={styles.mono} />
      <TextField label={f.b} value={b} onChangeText={setB} placeholder={f.bHint} autoCapitalize="none" autoCorrect={false} style={styles.mono} />
      <Button label="Check" variant="primary" disabled={!a.trim() || (!b.trim() && mode !== 'solve')} onPress={() => setVerdict(run(mode, a, b))} style={{ alignSelf: 'flex-start' }} />
      {verdict ? (
        <View style={[styles.result, { borderColor: toneColor }]} accessibilityLiveRegion="polite">
          <View style={styles.resultHead}>
            <Icon size={iconSize.md} color={toneColor} strokeWidth={iconStroke} />
            <Text variant="bodyMedium">{verdict.title}</Text>
          </View>
          {verdict.lines.map((l) => (
            <Text key={l} variant="small" tone="secondary">
              {l}
            </Text>
          ))}
        </View>
      ) : null}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  mono: { fontFamily: fontFamily.mono },
  result: { borderLeftWidth: 3, borderRadius: radius.sm, paddingLeft: space[3], paddingVertical: space[2], gap: space[1] },
  resultHead: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});

import { useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { View } from 'react-native';

import { space } from '@/theme/tokens';

import { parseExpression } from '../engines/expression';
import { viewportFromRanges, type Viewport } from '../engines/plot';
import { withVariable, type Range, type Visualization } from '../schema';
import { ExpressionInput, PanelSection } from '../ui/Panel';
import { VariableSlider } from '../ui/VariableSlider';

export type ExperimentProps<T extends Visualization> = {
  viz: T;
  onChange: (next: T) => void;
  /** Mask the result until a prediction has been recorded. */
  hidden: boolean;
  /** Extra panel content from the screen: prediction, notes, saving. */
  aside?: ReactNode;
  /** Comparison view: canvas only, no editing. */
  compact?: boolean;
};

export const HIDDEN_TEXT = 'Hidden until you record a prediction';

/** Sliders for every variable of a visualisation. */
export function VariablesPanel<T extends Visualization>({
  viz,
  onChange,
  title = 'Parameters',
  only,
}: {
  viz: T;
  onChange: (next: T) => void;
  title?: string;
  /** Limit to these variable names, in this order. */
  only?: readonly string[];
}) {
  const vars = only ? only.flatMap((n) => viz.variables.filter((v) => v.name === n)) : viz.variables;
  if (!vars.length) return null;
  return (
    <PanelSection title={title}>
      <View style={{ gap: space[2] }}>
        {vars.map((v) => (
          <VariableSlider key={v.name} variable={v} onChange={(value) => onChange(withVariable(viz, v.name, value))} />
        ))}
      </View>
    </PanelSection>
  );
}

/**
 * Edits one expression. Keeps the typed text locally and commits only text
 * that parses, so the visualisation always stays valid while typing.
 */
export function ExpressionEditor({
  label,
  prefix,
  value,
  variables,
  onCommit,
}: {
  label: string;
  prefix?: string;
  value: string;
  variables: readonly string[];
  onCommit: (s: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const parsed = parseExpression(draft, { variables });
  return (
    <ExpressionInput
      label={label}
      prefix={prefix}
      value={draft}
      error={parsed.ok ? null : parsed.error.message}
      onChangeText={(s) => {
        setDraft(s);
        if (parseExpression(s, { variables }).ok) onCommit(s);
      }}
    />
  );
}

/** Viewport state that starts from the schema's ranges and can be reset to them. */
export function useViewport(x: Range, y: Range): [Viewport, Dispatch<SetStateAction<Viewport>>, () => void] {
  const [viewport, setViewport] = useState<Viewport>(() => viewportFromRanges(x, y));
  return [viewport, setViewport, () => setViewport(viewportFromRanges(x, y))];
}

/**
 * Names an expression may use: the axis variables plus the sliders. Stable
 * while slider values change, so compiled expressions are reused.
 */
export function useAxisVariables(axis: string | readonly string[], viz: Pick<Visualization, 'variables'>): string[] {
  const key = [...(typeof axis === 'string' ? [axis] : axis), ...viz.variables.map((v) => v.name)].join(',');
  return useMemo(() => key.split(',').filter((s) => s.length > 0), [key]);
}

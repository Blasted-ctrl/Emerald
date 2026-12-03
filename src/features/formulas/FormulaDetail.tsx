import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { Copy, Pencil, Star, X } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RichText } from '@/components/rich';
import { Button, IconButton, PressableScale, Text } from '@/components/ui';
import { db } from '@/database/client';
import { FORMULA_KIND_LABELS, formulasRepo, type Formula } from '@/database/repositories/formulas';
import { knowledgeRepo } from '@/database/repositories/knowledge';
import { mutate } from '@/stores/dataStore';
import { showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

type CheckMode = 'recall' | 'explain';

/**
 * One entry in full, with a self-check: hide the formula (or its conditions),
 * answer on paper or aloud, reveal, and rate. When the entry is linked to a
 * concept, the rating is recorded as self-check evidence for it.
 */
export function FormulaDetail({
  formula: f,
  byId,
  onSelect,
  onClose,
}: {
  formula: Formula;
  byId: ReadonlyMap<string, Formula>;
  onSelect: (id: string) => void;
  onClose?: () => void;
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const [check, setCheck] = useState<CheckMode | null>(null);
  const [revealed, setRevealed] = useState(false);
  const hideFormula = check === 'recall' && !revealed;
  const hideConditions = check === 'explain' && !revealed;

  const startCheck = (mode: CheckMode) => {
    setCheck(mode);
    setRevealed(false);
  };

  const rate = async (outcome: number) => {
    const mode = check;
    setCheck(null);
    setRevealed(false);
    if (!f.conceptId || !mode) {
      showToast({ message: f.conceptId ? 'Done' : 'Done. Link a concept in Edit to count checks as evidence.' });
      return;
    }
    try {
      await mutate(['knowledge'], () =>
        knowledgeRepo.addEvidence(db(), {
          conceptId: f.conceptId!,
          sourceKind: 'self_check',
          occurredAt: Date.now(),
          outcome,
          independent: true,
          hintsUsed: 0,
          kind: mode === 'recall' ? 'recall' : 'explanation',
          difficulty: null,
          confidence: null,
          delayDays: null,
          notes: `Formula library: ${mode === 'recall' ? 'recalled' : 'explained conditions of'} ${f.name}`,
        }),
      );
      showToast({ message: 'Recorded as evidence' });
    } catch (e) {
      showError(e);
    }
  };

  const hidden = (label: string) => (
    <View style={[styles.hidden, { borderColor: colors.hairlineStrong }]}>
      <Text variant="small" tone="muted">
        {label}
      </Text>
    </View>
  );

  return (
    <View style={{ gap: space[5] }}>
      <View style={styles.head}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="caption" tone="muted">
            {[FORMULA_KIND_LABELS[f.kind], f.domain, f.courseName].filter(Boolean).join('  ·  ')}
          </Text>
          <Text variant="heading">{f.name}</Text>
        </View>
        <IconButton
          icon={Star}
          label={f.favourite ? 'Remove from starred' : 'Star'}
          selected={f.favourite}
          tone={f.favourite ? 'accent' : 'default'}
          onPress={() => mutate(['formulas'], () => formulasRepo.setFavourite(db(), f.id, !f.favourite)).catch(showError)}
        />
        <IconButton icon={Pencil} label="Edit" onPress={() => router.push({ pathname: '/formula-form', params: { id: f.id } })} />
        {onClose ? <IconButton icon={X} label="Close" onPress={onClose} /> : null}
      </View>

      {f.expression ? (
        hideFormula ? (
          hidden('Write the formula and what each symbol means, then reveal')
        ) : (
          <View style={[styles.math, { backgroundColor: colors.raised }]}>
            <RichText text={`$$${f.expression}$$`} />
          </View>
        )
      ) : null}

      {f.purpose ? <Text variant="body">{f.purpose}</Text> : null}

      {f.variables.length && !hideFormula ? (
        <Section title="Variables">
          {f.variables.map((v, i) => (
            <View key={`${v.symbol}-${i}`} style={styles.variable}>
              <Text variant="mono" style={styles.symbol}>
                {v.symbol}
              </Text>
              <Text variant="small" style={{ flex: 1 }}>
                {v.meaning}
              </Text>
              {v.unit ? (
                <Text variant="mono" tone="muted">
                  {v.unit}
                </Text>
              ) : null}
            </View>
          ))}
        </Section>
      ) : null}

      {f.assumptions ? (
        <Section title="When it holds">{hideConditions ? hidden('Say when it applies and when it fails, then reveal') : <Text variant="small">{f.assumptions}</Text>}</Section>
      ) : null}
      {f.derivation && !hideConditions ? (
        <Section title="Where it comes from">
          <RichText text={f.derivation} size="small" />
        </Section>
      ) : null}
      {f.example ? (
        <Section title="Example">
          <RichText text={f.example} size="small" />
        </Section>
      ) : null}
      {f.mistakes ? (
        <Section title="Common mistakes">
          <RichText text={f.mistakes} size="small" />
        </Section>
      ) : null}

      {f.related.length ? (
        <Section title="Related">
          <View style={styles.chips}>
            {f.related
              .map((id) => byId.get(id))
              .filter((r): r is Formula => !!r)
              .map((r) => (
                <PressableScale
                  key={r.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${r.name}`}
                  onPress={() => onSelect(r.id)}
                  style={({ pressed }) => [styles.chip, { borderColor: colors.hairlineStrong, backgroundColor: pressed ? colors.raised : 'transparent' }]}
                >
                  <Text variant="small">{r.name}</Text>
                </PressableScale>
              ))}
          </View>
        </Section>
      ) : null}

      <Section title="Sources">
        {f.sources.length ? (
          f.sources.map((s) => (
            <Text key={s} variant="small" tone="secondary">
              {s}
            </Text>
          ))
        ) : (
          <Text variant="small" tone="muted">
            {f.origin === 'starter' ? 'From the starter set. Check it against your course notes and add the source you use.' : 'None added'}
          </Text>
        )}
      </Section>

      <View style={[styles.check, { borderColor: colors.hairline }]}>
        <Text variant="label" tone="secondary">
          Check yourself
        </Text>
        {check == null ? (
          <View style={styles.actions}>
            {f.expression ? <Button label="Recall the formula" size="sm" onPress={() => startCheck('recall')} /> : null}
            {f.assumptions ? <Button label="Explain when it holds" size="sm" onPress={() => startCheck('explain')} /> : null}
            {f.expression ? (
              <Button
                label="Copy LaTeX"
                icon={Copy}
                size="sm"
                variant="ghost"
                onPress={() =>
                  Clipboard.setStringAsync(`$$${f.expression}$$`)
                    .then(() => showToast({ message: 'LaTeX copied' }))
                    .catch(showError)
                }
              />
            ) : null}
          </View>
        ) : !revealed ? (
          <View style={styles.actions}>
            <Button label="Reveal" variant="primary" size="sm" onPress={() => setRevealed(true)} />
            <Button label="Cancel" variant="ghost" size="sm" onPress={() => setCheck(null)} />
          </View>
        ) : (
          <View style={{ gap: space[2] }}>
            <Text variant="small" tone="secondary">
              How did it go, compared with what is shown?
            </Text>
            <View style={styles.actions}>
              <Button label="Got it" size="sm" variant="primary" onPress={() => rate(1)} />
              <Button label="Partly" size="sm" onPress={() => rate(0.5)} />
              <Button label="Missed it" size="sm" onPress={() => rate(0)} />
            </View>
          </View>
        )}
        {!f.conceptId ? (
          <Text variant="caption" tone="muted">
            Not linked to a concept, so checks are not recorded as evidence
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="label" tone="secondary">
        {title}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space[1] },
  math: { borderRadius: radius.md, paddingVertical: space[4], paddingHorizontal: space[4], alignItems: 'center' },
  hidden: { borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', padding: space[5], alignItems: 'center' },
  variable: { flexDirection: 'row', alignItems: 'baseline', gap: space[3] },
  symbol: { minWidth: 56 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.pill, paddingHorizontal: space[3], minHeight: 32, justifyContent: 'center' },
  check: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space[4], gap: space[3] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});

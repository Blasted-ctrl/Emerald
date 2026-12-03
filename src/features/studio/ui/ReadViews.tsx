import { ChevronDown, ChevronRight, Search } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Svg, { G, Path, Rect, Text as SvgText } from 'react-native-svg';

import { PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, iconStroke, radius, space } from '@/theme/tokens';

import { layoutMindMap, MIND_LAYOUT, wrapLabel } from '../mindmap/layout';
import type { ComparisonContent, FaqContent, FormulaSheetContent, GlossaryContent, GuideContent, MindMapContent } from '../validate/read';
import { Block, Cites, Rich } from './parts';

/** A question whose answer is hidden until asked for (retrieval before reading). */
function Toggle({ question, children }: { question: string; children: React.ReactNode }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <View style={{ gap: space[2] }}>
      <PressableScale static accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((o) => !o)} style={styles.toggle}>
        <Icon size={16} color={colors.textMuted} strokeWidth={iconStroke} style={{ marginTop: 3 }} />
        <View style={{ flex: 1 }}>
          <Rich text={question} />
        </View>
      </PressableScale>
      {open ? <View style={{ paddingLeft: space[6], gap: space[2] }}>{children}</View> : null}
    </View>
  );
}

export function GuideView({ data }: { data: GuideContent }) {
  return (
    <View style={styles.stack}>
      {data.overview ? (
        <Block>
          <Rich text={data.overview} />
        </Block>
      ) : null}
      {data.sections.map((s, i) => (
        <Block key={i} title={s.heading}>
          <Rich text={s.body} />
          <Cites list={s.citations} />
        </Block>
      ))}
      {data.selfTest.length ? (
        <Block title="Self-test" detail="Answer each one before you open it.">
          {data.selfTest.map((q, i) => (
            <Toggle key={i} question={`${i + 1}. ${q.question}`}>
              <Rich text={q.answer} />
            </Toggle>
          ))}
        </Block>
      ) : null}
    </View>
  );
}

export function FormulaSheetView({ data }: { data: FormulaSheetContent }) {
  const { colors } = useTheme();
  return (
    <View style={styles.stack}>
      {data.sections.map((s, i) => (
        <Block key={i} title={s.heading}>
          {s.formulas.map((f, j) => (
            <View key={j} style={[styles.formula, j > 0 && { borderTopColor: colors.hairline, borderTopWidth: StyleSheet.hairlineWidth }]}>
              <Text variant="label">{f.name}</Text>
              <Rich text={`$$${f.latex}$$`} />
              {f.meaning ? <Rich text={f.meaning} /> : null}
              {f.variables.length ? (
                <View style={{ gap: 2 }}>
                  {f.variables.map((v, k) => (
                    <Rich key={k} size="sm" text={`$${v.symbol}$: ${v.meaning}${v.unit ? ` (${v.unit})` : ''}`} />
                  ))}
                </View>
              ) : null}
              {f.conditions ? <Rich size="sm" text={`**Holds when:** ${f.conditions}`} /> : null}
              <Cites list={f.citations} />
            </View>
          ))}
        </Block>
      ))}
    </View>
  );
}

export function GlossaryView({ data }: { data: GlossaryContent }) {
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? data.terms.filter((t) => t.term.toLowerCase().includes(q) || t.definition.toLowerCase().includes(q)) : data.terms;
  }, [data.terms, query]);
  return (
    <View style={styles.stack}>
      <View style={[styles.search, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
        <Search size={16} color={colors.textMuted} strokeWidth={iconStroke} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={`Search ${data.terms.length} terms`}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Search terms"
          style={[styles.searchInput, { color: colors.text }]}
        />
      </View>
      <Block>
        {shown.length ? (
          shown.map((t, i) => (
            <View key={t.term} style={[styles.term, i > 0 && { borderTopColor: colors.hairline, borderTopWidth: StyleSheet.hairlineWidth }]}>
              <Text variant="bodyMedium" selectable>
                {t.term}
              </Text>
              <Rich text={t.definition} />
              {t.example ? <Rich size="sm" text={`*Example:* ${t.example}`} /> : null}
              {t.related.length ? (
                <Text variant="caption" tone="muted">
                  Related: {t.related.join(', ')}
                </Text>
              ) : null}
              <Cites list={t.citations} />
            </View>
          ))
        ) : (
          <Text variant="small" tone="muted">
            No term matches “{query}”.
          </Text>
        )}
      </Block>
    </View>
  );
}

export function FaqView({ data }: { data: FaqContent }) {
  return (
    <Block>
      {data.items.map((q, i) => (
        <Toggle key={i} question={`**${q.question}**`}>
          <Rich text={q.answer} />
          <Cites list={q.citations} />
        </Toggle>
      ))}
    </Block>
  );
}

const CELL_WIDTH = 220;
const ASPECT_WIDTH = 140;

export function ComparisonView({ data }: { data: ComparisonContent }) {
  const { colors } = useTheme();
  return (
    <View style={styles.stack}>
      <Block>
        <ScrollView horizontal showsHorizontalScrollIndicator>
          <View>
            <View style={[styles.tr, { borderBottomColor: colors.hairlineStrong }]}>
              <View style={{ width: ASPECT_WIDTH }} />
              {data.items.map((it) => (
                <View key={it} style={[styles.td, { width: CELL_WIDTH }]}>
                  <Text variant="label">{it}</Text>
                </View>
              ))}
            </View>
            {data.rows.map((r, i) => (
              <View key={i} style={[styles.tr, { borderBottomColor: colors.hairline }]}>
                <View style={[styles.td, { width: ASPECT_WIDTH }]}>
                  <Text variant="label" tone="secondary">
                    {r.aspect}
                  </Text>
                </View>
                {r.cells.map((c, j) => (
                  <View key={j} style={[styles.td, { width: CELL_WIDTH }]}>
                    {c ? <Rich size="sm" text={c} /> : <Text variant="small" tone="muted">—</Text>}
                  </View>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      </Block>
      {data.summary ? (
        <Block title="How to choose">
          <Rich text={data.summary} />
          <Cites list={data.citations} />
        </Block>
      ) : null}
    </View>
  );
}

export function MindMapView({ data }: { data: MindMapContent }) {
  const { colors } = useTheme();
  const layout = useMemo(() => layoutMindMap(data.root), [data.root]);
  const [selected, setSelected] = useState<string | null>(null);
  const node = layout.nodes.find((n) => n.id === selected) ?? null;
  const { nodeWidth: w, nodeHeight: h } = MIND_LAYOUT;
  return (
    <View style={styles.stack}>
      <Block detail="Tap an idea to read its note. Scroll sideways for deeper levels.">
        <ScrollView horizontal showsHorizontalScrollIndicator>
          <Svg width={layout.width} height={layout.height} accessibilityLabel={`Mind map of ${data.title}`}>
            {layout.edges.map((e) => {
              const mid = (e.x1 + e.x2) / 2;
              return <Path key={`${e.from}-${e.to}`} d={`M${e.x1},${e.y1} C${mid},${e.y1} ${mid},${e.y2} ${e.x2},${e.y2}`} stroke={colors.hairlineStrong} strokeWidth={1.25} fill="none" />;
            })}
            {layout.nodes.map((n) => {
              const lines = wrapLabel(n.label);
              const active = n.id === selected;
              const root = n.depth === 0;
              return (
                <G key={n.id} onPress={() => setSelected(active ? null : n.id)}>
                  <Rect
                    x={n.x}
                    y={n.y}
                    width={w}
                    height={h}
                    rx={radius.md}
                    fill={root ? colors.accentSoft : colors.raised}
                    stroke={active || root ? colors.accent : colors.hairline}
                    strokeWidth={active ? 1.5 : 1}
                  />
                  {lines.map((line, i) => (
                    <SvgText
                      key={i}
                      x={n.x + w / 2}
                      y={n.y + h / 2 + (i - (lines.length - 1) / 2) * 15 + 4}
                      fontSize={12}
                      fontFamily={root ? fontFamily.medium : fontFamily.regular}
                      fill={colors.text}
                      textAnchor="middle"
                    >
                      {line}
                    </SvgText>
                  ))}
                </G>
              );
            })}
          </Svg>
        </ScrollView>
      </Block>
      {node ? (
        <Block title={node.label}>
          {node.note ? <Rich text={node.note} /> : <Text variant="small" tone="muted">No note for this idea.</Text>}
        </Block>
      ) : null}
      <Block title="Outline" detail="The same map as a list, for reading or a screen reader.">
        <Outline node={data.root} depth={0} />
      </Block>
    </View>
  );
}

function Outline({ node, depth }: { node: MindMapContent['root']; depth: number }) {
  return (
    <View style={{ gap: space[1], paddingLeft: depth ? space[4] : 0 }}>
      <Text variant={depth === 0 ? 'bodyMedium' : 'body'} selectable>
        {node.label}
        {node.note ? <Text variant="small" tone="muted">{` — ${node.note}`}</Text> : null}
      </Text>
      {node.children.map((c) => (
        <Outline key={c.id} node={c} depth={depth + 1} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space[4] },
  toggle: { flexDirection: 'row', gap: space[2], alignItems: 'flex-start', minHeight: 36 },
  formula: { gap: space[2], paddingTop: space[3] },
  term: { gap: space[1], paddingTop: space[3] },
  search: { flexDirection: 'row', alignItems: 'center', gap: space[2], borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, paddingHorizontal: space[3], minHeight: 44 },
  searchInput: { flex: 1, fontFamily: fontFamily.regular, fontSize: 15, paddingVertical: space[2] },
  tr: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  td: { padding: space[2] },
});

import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { ArrowRight, Network, Sparkles } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Button, Card, EmptyState, PressableScale, Screen, Text } from '@/components/ui';
import { db } from '@/database/client';
import { tutorRepo } from '@/database/repositories/tutor';
import { EDGE_LABELS } from '@/features/knowledge/model/types';
import { Chip } from '@/features/practice/components';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, space } from '@/theme/tokens';

import {
  CONTEXT_LABELS,
  loadConnections,
  loadContext,
  parseContext,
  type ConceptConnections,
  type ContextRef,
} from './load';

export function hrefFor(ref: ContextRef): Href {
  switch (ref.kind) {
    case 'notebook':
      return { pathname: '/notebook/[id]', params: { id: ref.id } };
    case 'document':
      return { pathname: '/document/[id]', params: { id: ref.id } };
    case 'tutor':
      return { pathname: '/tutor', params: { c: ref.id } };
    case 'practice':
      return { pathname: '/exams/[id]', params: { id: ref.id } };
    case 'lab':
      return { pathname: '/lab/[id]', params: { id: ref.id } };
    case 'concept':
      return { pathname: '/knowledge', params: { concept: ref.id } };
  }
}

async function load(from: string | undefined) {
  const ref = parseContext(from);
  if (!ref) return null;
  const ctx = await loadContext(db(), ref);
  if (!ctx) return null;
  return { ctx, concepts: await loadConnections(db(), ctx) };
}

/**
 * Connections from wherever the student is: the concepts a note, document,
 * conversation, practice exam or simulation touches, how each links to
 * others, and the rest of their work that uses the same ideas.
 */
export function ConnectionsScreen() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  const router = useRouter();
  const { data, loading } = useQuery(
    () => load(from),
    ['knowledge', 'notebooks', 'documents', 'conversations', 'practice', 'sources'],
    [from],
  );

  if (loading)
    return (
      <Screen back title="Connections">
        {null}
      </Screen>
    );
  if (!data) {
    return (
      <Screen back title="Connections">
        <EmptyState icon={Network} title="Nothing to show" body="This item no longer exists." />
      </Screen>
    );
  }
  const { ctx, concepts } = data;
  return (
    <Screen back eyebrow={`Connections · ${CONTEXT_LABELS[ctx.ref.kind]}`} title={ctx.title}>
      <View style={styles.page}>
        {concepts.length ? (
          <Text variant="small" tone="secondary">
            {ctx.ref.kind === 'concept'
              ? 'How this concept links to others, and where it appears in your work.'
              : `Concepts from your knowledge map that ${ctx.ref.kind === 'practice' ? 'this exam practises' : 'appear here'}, how they connect, and where else you have met them.`}
          </Text>
        ) : (
          <EmptyState
            icon={Network}
            title="No concepts found here yet"
            body={
              ctx.ref.kind === 'notebook'
                ? 'Concepts are found by name in the note text. Handwritten pages are read once they are transcribed for search; add the concepts you are studying in Knowledge.'
                : 'Concepts are found by name. Add the ones you are studying in Knowledge, or connect this item to a course topic.'
            }
            action={<Button label="Open Knowledge" onPress={() => router.push('/knowledge')} />}
          />
        )}
        {concepts.map((c) => (
          <ConceptCard key={c.concept.id} item={c} isFocus={ctx.ref.kind === 'concept'} />
        ))}
      </View>
    </Screen>
  );
}

function ConceptCard({ item, isFocus }: { item: ConceptConnections; isFocus: boolean }) {
  const router = useRouter();
  const { colors } = useTheme();
  const { concept, edges, related, mentions } = item;

  const askTutor = async () => {
    try {
      const others = edges.slice(0, 3).map((e) => e.other.name);
      const draft = others.length
        ? `How does ${concept.name} connect to ${others.join(', ')}? Start from what I already know, show the shared structure, and say where the comparison stops working.`
        : `What does ${concept.name} build on, and where is it used? Connect it to what I already know and say where any analogy stops working.`;
      const id = await mutate(['conversations'], () =>
        tutorRepo.create(db(), {
          courseId: concept.courseId,
          mode: 'bridge',
          title: `Connecting ${concept.name}`,
        }),
      );
      router.push({ pathname: '/tutor', params: { c: id, draft } });
    } catch (e) {
      showError(e, 'The conversation could not be started');
    }
  };

  const meta = [
    concept.courseName,
    concept.topicName,
    isFocus ? null : mentions ? `mentioned ${mentions}×` : 'linked by topic',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <View style={{ flex: 1, gap: 2 }}>
          {isFocus ? null : <Text variant="title">{concept.name}</Text>}
          {meta ? (
            <Text variant="small" tone="secondary">
              {meta}
            </Text>
          ) : null}
        </View>
        <Button
          label="In Knowledge"
          size="sm"
          variant="ghost"
          onPress={() => router.push({ pathname: '/knowledge', params: { concept: concept.id } })}
        />
      </View>

      {edges.length ? (
        <View style={{ gap: 2 }}>
          {edges.slice(0, 6).map(({ edge, other, outgoing }) => (
            <PressableScale
              key={edge.id}
              static
              accessibilityRole="button"
              accessibilityLabel={`${outgoing ? `${EDGE_LABELS[edge.type]} ${other.name}` : `${other.name} is ${EDGE_LABELS[edge.type].toLowerCase()} this`}. Explore ${other.name}`}
              onPress={() =>
                router.push({ pathname: '/connections', params: { from: `concept:${other.id}` } })
              }
              style={({ pressed }) => [
                styles.edge,
                { backgroundColor: pressed ? colors.raised : 'transparent' },
              ]}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="label">
                  {outgoing ? (
                    <>
                      <Text variant="label" tone="muted">{`${EDGE_LABELS[edge.type]} `}</Text>
                      {other.name}
                    </>
                  ) : (
                    <>
                      {other.name}
                      <Text
                        variant="label"
                        tone="muted"
                      >{` · ${EDGE_LABELS[edge.type].toLowerCase()} this`}</Text>
                    </>
                  )}
                </Text>
                <Text variant="small" tone="secondary" numberOfLines={2}>
                  {edge.explanation}
                </Text>
              </View>
              <Text
                variant="mono"
                tone="muted"
                tabular
              >{`${Math.round(edge.confidence * 100)}%`}</Text>
              <ArrowRight size={iconSize.sm} color={colors.textMuted} strokeWidth={iconStroke} />
            </PressableScale>
          ))}
        </View>
      ) : (
        <Text variant="small" tone="muted">
          No connections recorded for this concept yet. Add one in Knowledge, or work it out with
          the tutor.
        </Text>
      )}

      {related.length ? (
        <View style={{ gap: space[2] }}>
          <Text variant="caption" tone="muted">
            Also in your work
          </Text>
          <View style={styles.chips}>
            {related.map((r) => (
              <Chip
                key={`${r.ref.kind}:${r.ref.id}`}
                label={r.title}
                selected={false}
                role="button"
                onPress={() => router.push(hrefFor(r.ref))}
              />
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.actions}>
        <Button
          label="Work out the links with the tutor"
          icon={Sparkles}
          size="sm"
          onPress={askTutor}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  page: { maxWidth: 860, width: '100%', alignSelf: 'flex-start', gap: space[4] },
  card: { gap: space[3] },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  edge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingVertical: space[2],
    paddingHorizontal: space[2],
    marginHorizontal: -space[2],
    borderRadius: 8,
    minHeight: 48,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  actions: { flexDirection: 'row', gap: space[2] },
});

import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  BookOpen,
  CalendarClock,
  CalendarPlus,
  ClipboardList,
  FileText,
  Lightbulb,
  ListChecks,
  NotebookPen,
  Pencil,
  Plus,
  Sparkles,
  Target,
  type LucideIcon,
} from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Divider, EmptyState, PressableScale, Screen, SectionHeader, Text } from '@/components/ui';
import { db } from '@/database/client';
import { examPlansRepo, REQUIREMENT_SOURCE_LABELS, type ScopeRow } from '@/database/repositories/examPlans';
import { knowledgeRepo } from '@/database/repositories/knowledge';
import { Badge, Chip, formatRatio, RatioBar } from '@/features/practice/components';
import { useLayout } from '@/hooks/useLayout';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';
import { format } from '@/utils/date';

import { EXAM_CENTER_TABLES, loadExamCenter, type ExamCenterData } from './queries';
import {
  CONFIDENCE_LABELS,
  describeReadiness,
  ESTIMATE_BAND_LABELS,
  ESTIMATE_BANDS,
  IMPORTANCE_LABELS,
  type Importance,
} from './readiness';

const pct = (p: number) => `${Math.round(p * 100)}%`;

/** Quiet leading icon for list rows. */
function Lead({ icon: Icon }: { icon: LucideIcon }) {
  const { colors } = useTheme();
  return <Icon size={iconSize.sm} color={colors.textMuted} strokeWidth={iconStroke} style={{ marginTop: 3 }} />;
}

/**
 * Exam Command Center: everything about one exam in one place. Readiness is
 * shown as a range with what evidence is missing, never as a predicted grade.
 */
export function ExamCenterScreen() {
  const { examId } = useLocalSearchParams<{ examId: string }>();
  const { data, loading } = useQuery(() => loadExamCenter(db(), examId, Date.now()), EXAM_CENTER_TABLES, [examId]);
  if (loading) return null;
  if (!data) {
    return (
      <Screen title="Exam not found" back>
        <EmptyState icon={CalendarClock} title="This exam no longer exists" />
      </Screen>
    );
  }
  return <ExamCenter data={data} />;
}

function ExamCenter({ data }: { data: ExamCenterData }) {
  const router = useRouter();
  const { twoColumns } = useLayout();
  const now = useNow(60_000);
  const { exam, course } = data;
  const past = exam.startsAt < now;
  const countdown = past ? 'Done' : data.daysLeft === 0 ? 'Today' : data.daysLeft === 1 ? 'Tomorrow' : `In ${data.daysLeft} days`;

  const left = (
    <View style={styles.col}>
      <ReadinessCard data={data} />
      <RequirementsCard data={data} />
      {data.finalSteps.length ? <FinalRevisionCard steps={data.finalSteps} /> : null}
      <PrioritiesCard data={data} />
      <MatrixCard data={data} />
      <ChallengesCard data={data} />
    </View>
  );
  const right = (
    <View style={styles.col}>
      <ScopeCard data={data} />
      <SessionsCard data={data} now={now} />
      <PracticeCard data={data} />
      <MistakesCard data={data} />
      <ObjectivesCard data={data} />
      <SourcesCard data={data} />
    </View>
  );

  return (
    <Screen
      back
      title={exam.title}
      eyebrow={course ? course.code || course.name : undefined}
      subtitle={[format.dateTime(exam.startsAt), countdown, exam.location, exam.weightPercent != null ? `${exam.weightPercent}% of the grade` : null].filter(Boolean).join('  ·  ')}
      actions={
        <>
          <Button label="Prep details" icon={Target} size="sm" onPress={() => router.push({ pathname: '/exam-prep-form', params: { examId: exam.id } })} />
          <Button label="Edit" icon={Pencil} size="sm" onPress={() => router.push({ pathname: '/exam-form', params: { id: exam.id } })} />
        </>
      }
    >
      {twoColumns ? (
        <View style={styles.columns}>
          <View style={{ flex: 3 }}>{left}</View>
          <View style={{ flex: 2 }}>{right}</View>
        </View>
      ) : (
        <View style={styles.col}>
          {left}
          {right}
        </View>
      )}
    </Screen>
  );
}

// ---- Readiness ------------------------------------------------------------------

function RangeBar({ low, high }: { low: number; high: number }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.rangeTrack, { backgroundColor: colors.raised }]} accessibilityLabel={`Between ${pct(low)} and ${pct(high)}`}>
      <View style={{ position: 'absolute', left: `${low * 100}%`, width: `${Math.max(1, (high - low) * 100)}%`, top: 0, bottom: 0, borderRadius: 4, backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accent }} />
    </View>
  );
}

function ReadinessCard({ data }: { data: ExamCenterData }) {
  const router = useRouter();
  const r = data.readiness;
  const shownMissing = r.missing.slice(0, 6);
  return (
    <Card>
      <SectionHeader title="Readiness" detail={CONFIDENCE_LABELS[r.confidence]} />
      {r.range ? (
        <View style={{ gap: space[2] }}>
          <Text variant="figure" tabular accessibilityLabel={`Estimated ${pct(r.range.low)} to ${pct(r.range.high)} of concepts known`}>
            {pct(r.range.low)}–{pct(r.range.high)}
          </Text>
          <RangeBar low={r.range.low} high={r.range.high} />
        </View>
      ) : null}
      <Text tone="secondary" style={{ marginTop: space[3] }}>
        {describeReadiness(r)}
      </Text>
      <View style={styles.statRow}>
        <Stat label="Concepts" value={String(r.total)} />
        <Stat label="With evidence" value={String(r.assessed)} />
        <Stat label="Coverage" value={pct(r.coverage)} />
        {r.assessedRange ? <Stat label="Where assessed" value={`${pct(r.assessedRange.low)}–${pct(r.assessedRange.high)}`} /> : null}
      </View>
      <Text variant="small" tone="muted" style={{ marginTop: space[3] }}>
        An estimate of how much of the material you know, from the evidence logged so far. It is not a predicted grade.
      </Text>
      {data.untrackedTopics > 0 && data.course ? (
        <View style={[styles.notice, { marginTop: space[4] }]}>
          <Text variant="small" tone="secondary" style={{ flex: 1 }}>
            {data.untrackedTopics === 1 ? '1 topic has' : `${data.untrackedTopics} topics have`} no concept yet, so nothing about it can be tracked.
          </Text>
          <Button
            label="Track topics"
            size="sm"
            icon={Plus}
            onPress={() =>
              mutate(['knowledge'], () => knowledgeRepo.createFromTopics(db(), data.exam.courseId))
                .then((n) => showToast({ message: n === 1 ? '1 concept created' : `${n} concepts created` }))
                .catch(showError)
            }
          />
        </View>
      ) : null}
      {shownMissing.length ? (
        <View style={{ marginTop: space[4], gap: space[2] }}>
          <Text variant="label">Evidence that is missing</Text>
          {shownMissing.map((m, i) => (
            <PressableScale
              key={`${m.conceptId}-${m.kind}-${i}`}
              static
              accessibilityRole="button"
              accessibilityLabel={`${m.name}: ${m.text}`}
              disabled={m.conceptId.startsWith('topic:')}
              onPress={() => router.push({ pathname: '/evidence-form', params: { conceptId: m.conceptId } })}
              style={styles.listRow}
            >
              <View style={{ flex: 1 }}>
                <Text variant="body" numberOfLines={1}>
                  {m.name}
                </Text>
                <Text variant="small" tone="secondary">
                  {m.text}
                </Text>
              </View>
              {m.importance === 3 ? <Badge label="High importance" tone="accent" /> : null}
            </PressableScale>
          ))}
          {r.missing.length > shownMissing.length ? (
            <Text variant="small" tone="muted">
              And {r.missing.length - shownMissing.length} more.
            </Text>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ minWidth: 92 }}>
      <Text variant="title" tabular>
        {value}
      </Text>
      <Text variant="small" tone="muted">
        {label}
      </Text>
    </View>
  );
}

// ---- Requirements and recommendations ------------------------------------------------

function RequirementsCard({ data }: { data: ExamCenterData }) {
  const router = useRouter();
  const { plan } = data;
  const top = data.priorities.slice(0, 4);
  return (
    <Card>
      <SectionHeader
        title="What is required"
        action={<Button label="Edit" size="sm" icon={Pencil} onPress={() => router.push({ pathname: '/exam-prep-form', params: { examId: data.exam.id } })} />}
      />
      {plan.target || plan.hoursPerWeek != null ? (
        <Text tone="secondary" style={{ marginBottom: space[3] }}>
          {[plan.target ? `Your goal: ${plan.target}` : null, plan.hoursPerWeek != null ? `${plan.hoursPerWeek} hours a week` : null].filter(Boolean).join('  ·  ')}
        </Text>
      ) : null}
      {plan.requirements.length ? (
        <View style={{ gap: space[2] }}>
          {plan.requirements.map((r, i) => (
            <View key={i} style={styles.bulletRow}>
              <Lead icon={ListChecks} />
              <Text style={{ flex: 1 }}>{r.text}</Text>
              <Badge label={REQUIREMENT_SOURCE_LABELS[r.source]} />
            </View>
          ))}
        </View>
      ) : (
        <Text tone="muted">Nothing recorded from the syllabus or professor yet. Add rules such as allowed calculators or chapters covered.</Text>
      )}
      <Divider />
      <View style={{ marginTop: space[4], gap: space[2] }}>
        <Text variant="label">Emerald suggests</Text>
        <Text variant="small" tone="muted">
          Recommendations from your evidence, separate from what the course requires.
        </Text>
        {top.length ? (
          top.map((p) => (
            <View key={p.conceptId} style={styles.bulletRow}>
              <Lead icon={Sparkles} />
              <Text style={{ flex: 1 }}>
                {p.name}
                <Text tone="secondary">{p.reasons.length ? `: ${p.reasons.slice(0, 2).join('; ')}` : ''}</Text>
              </Text>
            </View>
          ))
        ) : (
          <Text tone="muted">Nothing to suggest until the topics of this exam have concepts.</Text>
        )}
      </View>
    </Card>
  );
}

function FinalRevisionCard({ steps }: { steps: string[] }) {
  return (
    <Card>
      <SectionHeader title="Final revision" />
      <View style={{ gap: space[2] }}>
        {steps.map((s, i) => (
          <View key={i} style={styles.bulletRow}>
            <Text variant="mono" tone="muted" tabular>
              {i + 1}
            </Text>
            <Text style={{ flex: 1 }}>{s}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

function PrioritiesCard({ data }: { data: ExamCenterData }) {
  const router = useRouter();
  const list = data.priorities.slice(0, 8);
  return (
    <Card>
      <SectionHeader title="Priorities" detail={data.priorities.length ? String(data.priorities.length) : undefined} />
      {list.length ? (
        list.map((p, i) => (
          <View key={p.conceptId}>
            {i ? <Divider /> : null}
            <PressableScale
              static
              accessibilityRole="button"
              accessibilityLabel={`${p.name}. ${p.reasons.join('. ')}`}
              disabled={p.conceptId.startsWith('topic:')}
              onPress={() => router.push({ pathname: '/knowledge', params: { concept: p.conceptId } })}
              style={styles.listRow}
            >
              <Text variant="mono" tone="muted" tabular style={{ width: 18 }}>
                {i + 1}
              </Text>
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1}>{p.name}</Text>
                <Text variant="small" tone="secondary">
                  {p.reasons.join(' · ') || 'Keep it fresh'}
                </Text>
              </View>
              {p.importance !== 2 ? <Badge label={IMPORTANCE_LABELS[p.importance]} tone={p.importance === 3 ? 'accent' : 'neutral'} /> : null}
            </PressableScale>
          </View>
        ))
      ) : (
        <EmptyState compact icon={ListChecks} title="No concepts in scope" body="Choose the exam's topics, or add concepts to the course." />
      )}
    </Card>
  );
}

function MatrixCard({ data }: { data: ExamCenterData }) {
  const { colors } = useTheme();
  if (!data.items.length) return null;
  return (
    <Card>
      <SectionHeader title="Importance and strength" />
      <View style={styles.matrixRow}>
        <View style={styles.matrixHead} />
        {ESTIMATE_BANDS.map((b) => (
          <Text key={b} variant="caption" tone="muted" style={styles.matrixCell} numberOfLines={1}>
            {ESTIMATE_BAND_LABELS[b]}
          </Text>
        ))}
      </View>
      {data.matrix.map((row) => (
        <View key={row.importance} style={styles.matrixRow}>
          <Text variant="caption" tone="muted" style={styles.matrixHead}>
            {IMPORTANCE_LABELS[row.importance]}
          </Text>
          {ESTIMATE_BANDS.map((b) => {
            const names = row.cells[b];
            const urgent = row.importance === 3 && (b === 'weak' || b === 'unknown') && names.length > 0;
            return (
              <View
                key={b}
                style={[styles.matrixCell, styles.matrixBox, { backgroundColor: urgent ? colors.accentSoft : colors.raised, borderColor: urgent ? colors.accent : colors.hairline }]}
                accessibilityLabel={`${IMPORTANCE_LABELS[row.importance]} importance, ${ESTIMATE_BAND_LABELS[b]}: ${names.length ? names.join(', ') : 'none'}`}
              >
                <Text variant="label" tabular>
                  {names.length || '·'}
                </Text>
                {names.length ? (
                  <Text variant="caption" tone="secondary" numberOfLines={2}>
                    {names.slice(0, 2).join(', ')}
                    {names.length > 2 ? '…' : ''}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
      ))}
    </Card>
  );
}

function ChallengesCard({ data }: { data: ExamCenterData }) {
  const router = useRouter();
  if (!data.challenges.length) return null;
  return (
    <Card>
      <SectionHeader title="Next challenges" />
      <View style={{ gap: space[3] }}>
        {data.challenges.map((c) => (
          <View key={c.conceptId} style={styles.bulletRow}>
            <Lead icon={Lightbulb} />
            <View style={{ flex: 1 }}>
              <Text variant="bodyMedium">{c.name}</Text>
              <Text tone="secondary">{c.challenge.text}</Text>
            </View>
            <Button
              label="Log"
              size="sm"
              onPress={() =>
                router.push({
                  pathname: '/evidence-form',
                  params: { conceptId: c.challenge.type === 'prerequisite' ? c.challenge.conceptId : c.conceptId, ...(c.challenge.type === 'evidence' ? { kind: c.challenge.kind } : {}) },
                })
              }
            />
          </View>
        ))}
      </View>
    </Card>
  );
}

// ---- Scope ------------------------------------------------------------------------

type ScopeChoice = 0 | Importance;
const SCOPE_CHOICES: { value: ScopeChoice; label: string }[] = [
  { value: 0, label: 'Not in exam' },
  { value: 1, label: 'Low' },
  { value: 2, label: 'Normal' },
  { value: 3, label: 'High' },
];

function ScopeCard({ data }: { data: ExamCenterData }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const explicit = data.scope.length > 0;
  const choiceFor = (topicId: string): ScopeChoice => {
    if (!explicit) return 2;
    return data.scope.find((s) => s.topicId === topicId)?.importance ?? 0;
  };
  const set = (topicId: string, choice: ScopeChoice) => {
    // The first change turns "every topic" into an explicit list.
    const base: ScopeRow[] = explicit ? data.scope : data.topics.map((t) => ({ topicId: t.id, importance: 2 }));
    const rows = base.filter((r) => r.topicId !== topicId);
    if (choice) rows.push({ topicId, importance: choice });
    mutate(['exams'], () => examPlansRepo.setScope(db(), data.exam.id, rows)).catch(showError);
  };
  return (
    <Card>
      <SectionHeader
        title="What the exam covers"
        detail={data.topics.length ? `${explicit ? data.scope.length : data.topics.length}/${data.topics.length}` : undefined}
        action={
          explicit ? (
            <Button label="Use all topics" size="sm" variant="ghost" onPress={() => mutate(['exams'], () => examPlansRepo.setScope(db(), data.exam.id, [])).catch(showError)} />
          ) : null
        }
      />
      {!data.topics.length ? (
        <EmptyState
          compact
          icon={BookOpen}
          title="No topics in this course"
          body="Import the syllabus or add topics to the course."
          action={<Button label="Import syllabus" size="sm" onPress={() => router.push({ pathname: '/syllabus-import', params: { courseId: data.exam.courseId } })} />}
        />
      ) : (
        <>
          {!explicit ? (
            <Text variant="small" tone="muted" style={{ marginBottom: space[2] }}>
              Every topic counts until you say otherwise.
            </Text>
          ) : null}
          {data.topics.map((t, i) => {
            const choice = choiceFor(t.id);
            return (
              <View key={t.id}>
                {i ? <Divider /> : null}
                <PressableScale
                  static
                  accessibilityRole="button"
                  accessibilityLabel={`${t.name}: ${SCOPE_CHOICES.find((c) => c.value === choice)!.label}. Change`}
                  onPress={() => setOpen(open === t.id ? null : t.id)}
                  style={styles.listRow}
                >
                  <Text style={{ flex: 1, opacity: choice ? 1 : 0.5 }} numberOfLines={1}>
                    {t.name}
                  </Text>
                  <Text variant="small" tone={choice === 3 ? 'accent' : 'muted'}>
                    {SCOPE_CHOICES.find((c) => c.value === choice)!.label}
                  </Text>
                </PressableScale>
                {open === t.id ? (
                  <View style={styles.chips}>
                    {SCOPE_CHOICES.map((c) => (
                      <Chip key={c.value} label={c.label} selected={c.value === choice} onPress={() => set(t.id, c.value)} />
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
        </>
      )}
    </Card>
  );
}

// ---- Sessions, practice, mistakes ------------------------------------------------------

function SessionsCard({ data, now }: { data: ExamCenterData; now: number }) {
  const router = useRouter();
  const upcoming = data.sessions.filter((s) => (s.endsAt ?? s.startsAt) >= now);
  const done = data.sessions.length - upcoming.length;
  return (
    <Card>
      <SectionHeader
        title="Study plan"
        detail={data.sessions.length ? `${done}/${data.sessions.length} past` : undefined}
        action={<Button label={data.sessions.length ? 'Adjust' : 'Plan'} size="sm" icon={CalendarPlus} onPress={() => router.push({ pathname: '/study-plan', params: { examId: data.exam.id } })} />}
      />
      {upcoming.length ? (
        upcoming.slice(0, 4).map((s) => (
          <View key={s.id} style={styles.listRow}>
            <Text style={{ flex: 1 }} numberOfLines={1}>
              {s.title}
            </Text>
            <Text variant="mono" tone="muted" tabular>
              {format.dateTime(s.startsAt)}
            </Text>
          </View>
        ))
      ) : (
        <Text tone="muted">{data.sessions.length ? 'All planned sessions are behind you.' : 'No study sessions planned yet.'}</Text>
      )}
    </Card>
  );
}

function PracticeCard({ data }: { data: ExamCenterData }) {
  const router = useRouter();
  const list = data.practice.slice(0, 5);
  return (
    <Card>
      <SectionHeader
        title="Practice exams"
        action={<Button label="Generate" size="sm" icon={Sparkles} onPress={() => router.push({ pathname: '/exams/generate', params: { courseId: data.exam.courseId } })} />}
      />
      {list.length ? (
        list.map((p, i) => (
          <View key={p.id}>
            {i ? <Divider /> : null}
            <PressableScale static accessibilityRole="button" accessibilityLabel={`${p.title}, best ${formatRatio(p.bestRatio)}`} onPress={() => router.push(`/exams/${p.id}`, { withAnchor: true })} style={styles.listRow}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text numberOfLines={1}>{p.title}</Text>
                {p.bestRatio != null ? <RatioBar ratio={p.bestRatio} /> : null}
              </View>
              <Text variant="mono" tone="muted" tabular>
                {p.attemptCount ? `best ${formatRatio(p.bestRatio)}` : 'not taken'}
              </Text>
            </PressableScale>
          </View>
        ))
      ) : (
        <Text tone="muted">No practice exams for this course yet.</Text>
      )}
    </Card>
  );
}

function MistakesCard({ data }: { data: ExamCenterData }) {
  const router = useRouter();
  if (!data.mistakes.length) return null;
  return (
    <Card>
      <SectionHeader title="Open mistakes" detail={String(data.mistakes.length)} />
      {data.mistakes.slice(0, 5).map((m, i) => (
        <View key={m.id}>
          {i ? <Divider /> : null}
          <PressableScale static accessibilityRole="button" accessibilityLabel={m.problem} onPress={() => router.push({ pathname: '/mistake-form', params: { id: m.id } })} style={styles.listRow}>
            <Lead icon={NotebookPen} />
            <Text style={{ flex: 1 }} numberOfLines={2}>
              {m.problem || m.incorrectStep || 'Mistake'}
            </Text>
          </PressableScale>
        </View>
      ))}
    </Card>
  );
}

function ObjectivesCard({ data }: { data: ExamCenterData }) {
  const { colors } = useTheme();
  if (!data.objectives.length) return null;
  const stages = ['introduced', 'practiced', 'assessed', 'mastered'] as const;
  const labels = { introduced: 'Introduced', practiced: 'Practised', assessed: 'Assessed', mastered: 'Mastered' };
  return (
    <Card>
      <SectionHeader title="Objectives" detail={`${data.objectives.filter((o) => o.stages.mastered).length}/${data.objectives.length} mastered`} />
      <View style={[styles.listRow, { minHeight: 0 }]}>
        <View style={{ flex: 1 }} />
        {stages.map((s) => (
          <Text key={s} variant="caption" tone="muted" style={styles.stageHead} numberOfLines={1}>
            {labels[s]}
          </Text>
        ))}
      </View>
      {data.objectives.slice(0, 12).map((o) => (
        <View key={o.id} style={styles.listRow} accessibilityLabel={`${o.name}: ${stages.filter((s) => o.stages[s]).map((s) => labels[s]).join(', ') || 'not started'}`}>
          <Text style={{ flex: 1 }} numberOfLines={2}>
            {o.name}
          </Text>
          {stages.map((s) => (
            <View key={s} style={styles.stageHead}>
              <View style={[styles.stageDot, { backgroundColor: o.stages[s] ? colors.accent : 'transparent', borderColor: o.stages[s] ? colors.accent : colors.hairlineStrong }]} />
            </View>
          ))}
        </View>
      ))}
    </Card>
  );
}

function SourcesCard({ data }: { data: ExamCenterData }) {
  const router = useRouter();
  const syl = data.syllabus?.extraction;
  const hasSyllabus = !!syl && (syl.books.length > 0 || !!syl.course.officeHours || !!syl.course.professor);
  return (
    <Card>
      <SectionHeader
        title="Sources"
        action={<Button label="Import syllabus" size="sm" icon={ClipboardList} onPress={() => router.push({ pathname: '/syllabus-import', params: { courseId: data.exam.courseId } })} />}
      />
      {data.sourceDocs.length ? (
        data.sourceDocs.map((d) => (
          <PressableScale key={d.id} static accessibilityRole="button" accessibilityLabel={`Open ${d.title}`} onPress={() => router.push(`/document/${d.id}`)} style={styles.listRow}>
            <Lead icon={FileText} />
            <Text style={{ flex: 1 }} numberOfLines={1}>
              {d.title}
            </Text>
          </PressableScale>
        ))
      ) : (
        <Text tone="muted">No study material chosen. Pick documents under Prep details.</Text>
      )}
      {hasSyllabus ? (
        <View style={{ marginTop: space[4], gap: space[1] }}>
          <Text variant="label">From the syllabus</Text>
          {syl.course.professor ? <Text tone="secondary">Instructor: {syl.course.professor}</Text> : null}
          {syl.course.officeHours ? <Text tone="secondary">Office hours: {syl.course.officeHours}</Text> : null}
          {syl.books.map((b) => (
            <Text key={b} tone="secondary">
              Book: {b}
            </Text>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: 'row', gap: space[5], alignItems: 'flex-start' },
  col: { gap: space[5] },
  statRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[5], marginTop: space[4] },
  rangeTrack: { height: 10, borderRadius: radius.sm, overflow: 'hidden' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: space[3], flexWrap: 'wrap' },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 48, paddingVertical: space[2] },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], paddingBottom: space[3] },
  matrixRow: { flexDirection: 'row', gap: space[2], marginBottom: space[2], alignItems: 'stretch' },
  matrixHead: { width: 56, alignSelf: 'center' },
  matrixCell: { flex: 1 },
  matrixBox: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[2], minHeight: 52, gap: 2 },
  stageHead: { width: 64, alignItems: 'center', textAlign: 'center' },
  stageDot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5 },
});

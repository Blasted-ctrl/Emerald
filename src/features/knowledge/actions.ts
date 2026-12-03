import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { db } from '@/database/client';
import { knowledgeRepo, type ConceptEdge, type Mistake } from '@/database/repositories/knowledge';
import { mutate } from '@/stores/dataStore';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import type { ID } from '@/types/models';

import { buildLearningExport } from './exportData';
import { EDGE_LABELS, MISTAKE_STATUS_LABELS, type EdgeStatus, type Evidence, type MistakeStatus } from './model';
import { loadKnowledge } from './queries';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export async function createConceptsFromTopics(courseId: ID, courseName: string): Promise<void> {
  try {
    const n = await mutate(['knowledge'], () => knowledgeRepo.createFromTopics(db(), courseId));
    showToast({ message: n ? `${plural(n, 'concept')} created from ${courseName}` : `${courseName} has no topics without a concept` });
  } catch (e) {
    showError(e, 'Concepts could not be created');
  }
}

export async function backfillEvidence(): Promise<void> {
  try {
    const r = await mutate(['knowledge'], () => knowledgeRepo.backfillEvidence(db()));
    showToast({
      message:
        r.reviews || r.answers
          ? `Added ${plural(r.reviews, 'flashcard review')}; ${plural(r.answers, 'graded answer')} now counted`
          : 'No past reviews or graded answers match a concept yet',
    });
  } catch (e) {
    showError(e, 'Past activity could not be read');
  }
}

function fileDate(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Exports concepts, connections, evidence, the journal and current estimates as one JSON file. */
export async function exportLearningData(): Promise<void> {
  try {
    const now = Date.now();
    const [records, data] = await Promise.all([knowledgeRepo.exportRecords(db()), loadKnowledge(db(), now)]);
    const text = JSON.stringify(buildLearningExport(records, data.concepts, now), null, 2);
    const name = `emerald-learning-data-${fileDate(now)}.json`;
    if (Platform.OS === 'web') {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      return;
    }
    const dir = new Directory(Paths.cache, 'exports');
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const file = new File(dir, name);
    if (file.exists) file.delete();
    file.create();
    await file.write(text);
    if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device');
    await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Export learning data', UTI: 'public.json' });
  } catch (e) {
    showError(e, 'The export could not be created');
  }
}

export async function deleteEvidence(e: Evidence): Promise<void> {
  const ok = await confirm({
    title: 'Delete this evidence?',
    message: 'The estimate for this concept is recomputed without it. The original review or exam answer is not changed.',
    confirmLabel: 'Delete',
    destructive: true,
  });
  if (!ok) return;
  try {
    await mutate(['knowledge'], () => knowledgeRepo.removeEvidence(db(), e.id));
  } catch (err) {
    showError(err);
  }
}

/** Deletes evidence for one concept, or for every concept with null. */
export async function clearEvidence(concept: { id: ID; name: string } | null, count: number): Promise<void> {
  const ok = await confirm({
    title: concept ? `Delete all evidence for ${concept.name}?` : 'Delete all learning evidence?',
    message: concept
      ? `${plural(count, 'evidence record')} will be deleted and the concept will show as having no evidence. This cannot be undone.`
      : `${plural(count, 'evidence record')} across all concepts will be deleted, and every concept will show as having no evidence. Concepts, connections and the mistake journal are kept. This cannot be undone.`,
    details: ['Flashcard reviews and exam attempts are not deleted. "Derive evidence from past activity" can rebuild evidence from them.'],
    confirmLabel: 'Delete evidence',
    destructive: true,
  });
  if (!ok) return;
  try {
    const n = await mutate(['knowledge'], () => knowledgeRepo.clearEvidence(db(), concept?.id ?? null));
    showToast({ message: `${plural(n, 'evidence record')} deleted` });
  } catch (e) {
    showError(e);
  }
}

export async function setEdgeStatus(edge: ConceptEdge, status: EdgeStatus): Promise<void> {
  try {
    await mutate(['knowledge'], () => knowledgeRepo.setEdgeStatus(db(), edge.id, status));
  } catch (e) {
    showError(e);
  }
}

export async function deleteEdge(edge: ConceptEdge, names: { from: string; to: string }): Promise<boolean> {
  const ok = await confirm({
    title: 'Delete this connection?',
    message: `${names.from} — ${EDGE_LABELS[edge.type].toLowerCase()} — ${names.to}. Reject it instead to keep a record that it was considered.`,
    confirmLabel: 'Delete',
    destructive: true,
  });
  if (!ok) return false;
  try {
    await mutate(['knowledge'], () => knowledgeRepo.removeEdge(db(), edge.id));
    return true;
  } catch (e) {
    showError(e);
    return false;
  }
}

export async function setMistakeStatus(m: Mistake, status: MistakeStatus): Promise<boolean> {
  try {
    await mutate(['knowledge'], () => knowledgeRepo.setMistakeStatus(db(), m.id, status));
    showToast({ message: `Marked ${MISTAKE_STATUS_LABELS[status].toLowerCase()}` });
    return true;
  } catch (e) {
    showError(e);
    return false;
  }
}

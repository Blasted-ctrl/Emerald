import { useLocalSearchParams } from 'expo-router';
import { Sparkles } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, EmptyState, Screen, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { foldersRepo } from '@/database/repositories/folders';
import { sourcesRepo } from '@/database/repositories/sources';
import { suggestionsRepo } from '@/database/repositories/suggestions';
import { useQuery } from '@/hooks/useQuery';
import { showError } from '@/stores/overlayStore';
import { space } from '@/theme/tokens';

import { askAction, type AskActionId } from './actions';
import { ActionPicker, dismissSuggestion } from './AskPanel';
import { numberSuggestions } from './layer';
import { startAsk } from './run';
import { SuggestionCard } from './SuggestionCard';

/**
 * Ask Emerald about a whole folder (its notebooks and PDFs, subfolders
 * included). Material is chosen by the cache-versus-retrieval policy, and
 * every answer cites the pages it used.
 */
export function FolderAskScreen() {
  const { folderId } = useLocalSearchParams<{ folderId: string }>();
  const [actionId, setActionId] = useState<AskActionId>('study_guide');
  const [question, setQuestion] = useState('');
  const [sending, setSending] = useState(false);

  const folder = useQuery(() => foldersRepo.get(db(), folderId), ['notebooks', 'documents'], [folderId]);
  const sourceCount = useQuery(async () => (await sourcesRepo.idsFor(db(), { kind: 'folder', id: folderId })).length, ['sources'], [folderId]);
  const list = useQuery(() => suggestionsRepo.forFolder(db(), folderId), ['suggestions'], [folderId]);
  const items = useMemo(() => list.data ?? [], [list.data]);
  const numbers = useMemo(() => numberSuggestions(items), [items]);

  const name = folder.data?.name ?? 'Folder';
  const needsQuestion = actionId === 'question' && !question.trim();

  const ask = async () => {
    setSending(true);
    try {
      await startAsk({ scope: { kind: 'folder', folderId, title: name }, action: askAction(actionId), question });
      setQuestion('');
    } catch (e) {
      showError(e);
    } finally {
      setSending(false);
    }
  };

  return (
    <Screen title="Ask Emerald" eyebrow={name} back>
      <View style={styles.composer}>
        <Text variant="small" tone="secondary">
          {sourceCount.data
            ? `Searches ${sourceCount.data} indexed ${sourceCount.data === 1 ? 'item' : 'items'} in this folder and its subfolders.`
            : 'Nothing in this folder is indexed yet. PDFs and typed notes are indexed in the background.'}
        </Text>
        {/* Selection-level actions make little sense for a whole folder. */}
        <ActionPicker value={actionId} onChange={setActionId} exclude={['latex', 'check']} />
        <TextField
          label="Question"
          placeholder={actionId === 'question' ? 'What do you want to know?' : 'Optional: add detail'}
          value={question}
          onChangeText={setQuestion}
          multiline
        />
        <View style={styles.row}>
          <Button label={sending ? 'Asking' : 'Ask'} icon={Sparkles} variant="primary" onPress={ask} loading={sending} disabled={sending || needsQuestion} />
        </View>
      </View>
      {items.length ? (
        <View style={styles.list}>
          {items.map((s) => (
            <SuggestionCard key={s.id} suggestion={s} n={numbers.get(s.id) ?? null} onDismiss={() => dismissSuggestion(s.id)} />
          ))}
        </View>
      ) : list.loading ? null : (
        <EmptyState icon={Sparkles} title="No answers yet" body="Ask for a study guide, practice questions or anything about this folder." />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  composer: { gap: space[3], marginBottom: space[5] },
  row: { flexDirection: 'row' },
  list: { gap: space[3] },
});

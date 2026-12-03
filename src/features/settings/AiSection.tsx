import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Divider, SectionHeader, SegmentedControl, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { aiUsageRepo } from '@/database/repositories/aiUsage';
import { useQuery } from '@/hooks/useQuery';
import { checkConnection, type ModelKey } from '@/services/ai/client';
import { useAiConnection } from '@/services/ai/connection';
import { showError, showToast } from '@/stores/overlayStore';
import { space } from '@/theme/tokens';

const FEATURE_LABELS: Record<string, string> = {
  tutor: 'Tutor',
  study_guide: 'Study guides',
  cards: 'Card generation',
  exam: 'Exam generation',
  grading: 'Grading',
  handwriting: 'Handwriting',
  study_plan: 'Study plans',
};

const fmt = new Intl.NumberFormat();

/**
 * Connection to the user's own Emerald AI server. The OpenAI key stays on that
 * server; this device only stores the server address and an access token
 * (in secure storage).
 */
export function AiSection() {
  const conn = useAiConnection();
  return (
    <Card>
      <SectionHeader title="AI server" detail={conn.serverUrl && conn.hasToken ? 'Set up' : 'Not set up'} />
      <Text variant="small" tone="secondary">
        AI features send only the material you select to your own Emerald server, which forwards it to OpenAI. Your
        OpenAI key stays on that server. See server/README.md to run it on your PC.
      </Text>
      <View style={{ height: space[4] }} />
      {/* Remounts with the stored values, so the drafts never go stale. */}
      <ConnectionForm key={`${conn.serverUrl}|${conn.hasToken}`} />
      <Divider />
      <View style={styles.stacked}>
        <View style={{ gap: 2 }}>
          <Text variant="body">Model</Text>
          <Text variant="small" tone="secondary">
            Fast is cheapest, Best is the most capable. Exams and grading always use at least Standard.
          </Text>
        </View>
        <View>
          <SegmentedControl<ModelKey>
            accessibilityLabel="AI model"
            value={conn.model}
            onChange={(m) => conn.save({ model: m }).catch(showError)}
            options={[
              { value: 'fast', label: 'Fast' },
              { value: 'standard', label: 'Standard' },
              { value: 'best', label: 'Best' },
            ]}
          />
        </View>
      </View>
      <Divider />
      <UsageSummary />
    </Card>
  );
}

function ConnectionForm() {
  const conn = useAiConnection();
  const [url, setUrl] = useState(conn.serverUrl);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);

  const save = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const nextUrl = url.trim().replace(/\/+$/, '');
      const nextToken = token.trim() || (await conn.getToken()) || '';
      const result = await checkConnection(nextUrl, nextToken);
      setStatus(result);
      // Save even when the check fails, so a server that is offline right now can be set up ahead of time.
      await conn.save({ serverUrl: nextUrl });
      if (token.trim()) await conn.setToken(token.trim());
      if (result.ok) showToast({ message: 'AI server connected' });
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: space[3] }}>
      <TextField
        label="Server address"
        value={url}
        onChangeText={setUrl}
        placeholder="http://192.168.1.20:8787"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        helper="Your PC's address on this Wi-Fi network, as printed when the server starts"
      />
      <TextField
        label="Access token"
        value={token}
        onChangeText={setToken}
        placeholder={conn.hasToken ? 'Saved. Type a new one to replace it' : 'EMERALD_ACCESS_TOKEN from server/.env'}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
        textContentType="password"
      />
      <View style={styles.actions}>
        {status ? (
          <Text variant="small" tone={status.ok ? 'accent' : 'danger'} style={{ flex: 1 }}>
            {status.message}
          </Text>
        ) : (
          <View style={{ flex: 1 }} />
        )}
        {conn.hasToken ? (
          <Button
            label="Forget token"
            variant="ghost"
            onPress={() => {
              conn.setToken(null).catch(showError);
              setStatus(null);
            }}
          />
        ) : null}
        <Button label="Save and test" variant="primary" loading={busy} disabled={!url.trim()} onPress={save} />
      </View>
    </View>
  );
}

function UsageSummary() {
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const since = monthStart.getTime();
  const { data } = useQuery(() => aiUsageRepo.totals(db(), since), ['conversations', 'flashcards', 'practice'], [since]);
  const features = Object.entries(data?.byFeature ?? {});
  return (
    <View style={{ gap: space[2], paddingTop: space[2] }}>
      <View style={styles.row}>
        <Text variant="body" style={{ flex: 1 }}>
          Usage this month
        </Text>
        <Text variant="mono" tone="secondary" tabular>
          {fmt.format(data?.requests ?? 0)} requests · {fmt.format((data?.inputTokens ?? 0) + (data?.outputTokens ?? 0))} tokens
        </Text>
      </View>
      {features.map(([feature, t]) => (
        <View key={feature} style={styles.row}>
          <Text variant="small" tone="secondary" style={{ flex: 1 }}>
            {FEATURE_LABELS[feature] ?? feature}
          </Text>
          <Text variant="mono" tone="muted" tabular>
            {fmt.format(t.inputTokens)} in · {fmt.format(t.outputTokens)} out
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 40, flexWrap: 'wrap' },
  stacked: { gap: space[3], paddingVertical: space[3] },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
});

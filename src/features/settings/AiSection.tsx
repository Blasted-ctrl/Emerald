import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  Button,
  Card,
  Divider,
  PressableScale,
  SectionHeader,
  SegmentedControl,
  Text,
  TextField,
} from '@/components/ui';
import { db } from '@/database/client';
import { aiUsageRepo } from '@/database/repositories/aiUsage';
import { useQuery } from '@/hooks/useQuery';
import {
  activeModelLabel,
  checkConnection,
  type ModelKey,
  type Privacy,
  type ProviderChoice,
  type ServerProvider,
} from '@/services/ai/client';
import { useAiConnection } from '@/services/ai/connection';
import { showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

const FEATURE_LABELS: Record<string, string> = {
  tutor: 'Tutor',
  study_guide: 'Study guides',
  cards: 'Card generation',
  exam: 'Exam generation',
  grading: 'Grading',
  handwriting: 'Handwriting',
  study_plan: 'Study plans',
  studio: 'Studio',
  audio_question: 'Audio questions',
  syllabus: 'Syllabus import',
  ask: 'Ask Emerald',
  live: 'Live assistance',
  embeddings: 'Semantic search',
  transcription: 'Handwriting reading',
  lesson: 'Lesson drafts',
};

const fmt = new Intl.NumberFormat();

/**
 * Connection to the user's own Emerald AI server, and how it routes requests.
 * Provider keys stay on that server; this device only stores the server
 * address, an access token (in secure storage) and the routing preference.
 */
export function AiSection() {
  const conn = useAiConnection();
  const router = useRouter();
  return (
    <Card>
      <SectionHeader
        title="AI server"
        detail={conn.serverUrl && conn.hasToken ? 'Set up' : 'Not set up'}
      />
      <Text variant="small" tone="secondary">
        AI features send only the material you select to your own Emerald server, which forwards it
        to the provider you set up there (OpenAI, Anthropic, Gemini, OpenRouter or a local Ollama
        model). Provider keys stay on that server. See server/README.md and AI_PROVIDER_GUIDE.md to
        run it on your PC.
      </Text>
      <View style={{ height: space[4] }} />
      {/* Remounts with the stored values, so the drafts never go stale. */}
      <ConnectionForm key={`${conn.serverUrl}|${conn.hasToken}`} />
      <Divider />
      <View style={styles.stacked}>
        <View style={{ gap: 2, flex: 1 }}>
          <Text variant="body">Personalisation</Text>
          <Text variant="small" tone="secondary">
            Depth, rigour, hints and examples, plus the notes about your learning the tutor may use.
            Everything it is told is shown there.
          </Text>
        </View>
        <View>
          <Button label="Open" size="sm" onPress={() => router.push('/personalisation')} />
        </View>
      </View>
      <Divider />
      <View style={styles.stacked}>
        <View style={{ gap: 2 }}>
          <Text variant="body">Model</Text>
          <Text variant="small" tone="secondary">
            Fast is cheapest, Best is the most capable. Exams and grading always use at least
            Standard.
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
      <RoutingSettings />
      <Divider />
      <UsageSummary />
    </Card>
  );
}

/** A wrapping row of selectable chips, for lists too long for a segmented control. */
function Chips<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: {
  options: readonly { value: T; label: string; hint?: string }[];
  value: T;
  onChange: (v: T) => void;
  accessibilityLabel: string;
}) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      style={styles.chips}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <PressableScale
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.label}
            accessibilityHint={o.hint}
            onPress={() => onChange(o.value)}
            style={[
              styles.chip,
              {
                backgroundColor: on ? colors.accentSoft : colors.raised,
                borderColor: on ? colors.accent : colors.hairline,
              },
            ]}
          >
            <Text variant="label" tone={on ? 'accent' : 'secondary'} numberOfLines={1}>
              {o.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

const capabilityHint = (p: ServerProvider): string =>
  [
    p.capabilities.local ? 'runs on your PC' : 'cloud',
    p.capabilities.vision ? 'reads images' : 'text only',
    `${Math.round(p.capabilities.maxContext / 1000)}k context`,
  ].join(', ');

/** Provider choice, model override, privacy and the model of the last answer. */
function RoutingSettings() {
  const conn = useAiConnection();
  const [refreshing, setRefreshing] = useState(false);
  const localOnly = conn.privacy === 'local-only';
  const providers = conn.serverProviders;
  const visible = localOnly ? providers.filter((p) => p.capabilities.local) : providers;
  const picked = providers.find((p) => p.id === conn.provider);
  const hasLocal = providers.some((p) => p.capabilities.local);

  const providerOptions: { value: ProviderChoice; label: string; hint?: string }[] = [
    { value: 'auto', label: 'Auto', hint: 'The server picks a capable provider' },
    ...visible.map((p) => ({
      value: p.id as ProviderChoice,
      label: p.label,
      hint: capabilityHint(p),
    })),
  ];
  if (conn.provider !== 'auto' && !providerOptions.some((o) => o.value === conn.provider)) {
    providerOptions.push({ value: conn.provider, label: `${conn.provider} (not available)` });
  }

  const DEFAULT_MODEL = '__tier__';
  const modelOptions = picked
    ? [
        {
          value: DEFAULT_MODEL,
          label: `${conn.model[0]!.toUpperCase()}${conn.model.slice(1)} tier (${picked.tiers[conn.model]})`,
        },
        ...picked.models.map((m) => ({ value: m, label: m })),
      ]
    : [];

  const refresh = async () => {
    setRefreshing(true);
    try {
      const result = await checkConnection(conn.serverUrl, (await conn.getToken()) ?? '');
      if (result.providers) await conn.save({ serverProviders: result.providers });
      if (!result.ok) showToast({ message: result.message, tone: 'danger' });
    } catch (e) {
      showError(e);
    } finally {
      setRefreshing(false);
    }
  };

  const setPrivacy = (privacy: Privacy) => {
    const patch: Parameters<typeof conn.save>[0] = { privacy };
    // A cloud provider choice makes no sense with Local only.
    if (privacy === 'local-only' && picked && !picked.capabilities.local)
      Object.assign(patch, { provider: 'auto', providerModel: null });
    conn.save(patch).catch(showError);
  };

  return (
    <View style={styles.stacked}>
      <View style={styles.row}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="body">Provider</Text>
          <Text variant="small" tone="secondary">
            Auto uses the first provider on your server that can handle each request (images,
            structured output, size). Picking one uses it whenever it can.
          </Text>
        </View>
        <Button
          label="Refresh"
          size="sm"
          variant="ghost"
          loading={refreshing}
          disabled={!conn.serverUrl || !conn.hasToken}
          onPress={refresh}
        />
      </View>
      {providers.length ? (
        <Chips<ProviderChoice>
          accessibilityLabel="AI provider"
          value={conn.provider}
          options={providerOptions}
          onChange={(provider) => conn.save({ provider, providerModel: null }).catch(showError)}
        />
      ) : (
        <Text variant="small" tone="muted">
          Save and test the connection above to list the providers your server has.
        </Text>
      )}

      {picked && modelOptions.length > 1 ? (
        <View style={{ gap: space[2] }}>
          <Text variant="body">Model</Text>
          <Chips<string>
            accessibilityLabel="Model override"
            value={conn.providerModel ?? DEFAULT_MODEL}
            options={modelOptions}
            onChange={(m) =>
              conn.save({ providerModel: m === DEFAULT_MODEL ? null : m }).catch(showError)
            }
          />
        </View>
      ) : null}

      <View style={{ gap: space[2] }}>
        <Text variant="body">Privacy</Text>
        <View>
          <SegmentedControl<Privacy>
            accessibilityLabel="AI privacy"
            value={conn.privacy}
            onChange={setPrivacy}
            options={[
              { value: 'any', label: 'Any provider' },
              { value: 'local-only', label: 'Local only' },
            ]}
          />
        </View>
        <Text
          variant="small"
          tone={localOnly && providers.length > 0 && !hasLocal ? 'danger' : 'secondary'}
        >
          {localOnly
            ? hasLocal || providers.length === 0
              ? 'Requests go only to a local model on your PC. If it cannot handle one (for example images), the request fails instead of using a cloud provider.'
              : 'Your server has no local model, so AI requests will fail until you set up Ollama (OLLAMA_BASE_URL) or choose Any provider.'
            : 'Requests may go to any provider configured on your server.'}
        </Text>
      </View>

      <View style={styles.row}>
        <Text variant="small" tone="secondary" style={{ flex: 1 }}>
          Last answer
        </Text>
        <Text variant="mono" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
          {conn.lastActive ? activeModelLabel(conn.lastActive) : 'None yet'}
        </Text>
      </View>
      {conn.lastActive?.note ? (
        <Text variant="small" tone="muted">
          {conn.lastActive.note}
        </Text>
      ) : null}
    </View>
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
      await conn.save(
        result.providers
          ? { serverUrl: nextUrl, serverProviders: result.providers }
          : { serverUrl: nextUrl },
      );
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
        placeholder={
          conn.hasToken
            ? 'Saved. Type a new one to replace it'
            : 'EMERALD_ACCESS_TOKEN from server/.env'
        }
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
        <Button
          label="Save and test"
          variant="primary"
          loading={busy}
          disabled={!url.trim()}
          onPress={save}
        />
      </View>
    </View>
  );
}

function UsageSummary() {
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const since = monthStart.getTime();
  const { data } = useQuery(
    () => aiUsageRepo.totals(db(), since),
    ['conversations', 'flashcards', 'practice'],
    [since],
  );
  const features = Object.entries(data?.byFeature ?? {});
  return (
    <View style={{ gap: space[2], paddingTop: space[2] }}>
      <View style={styles.row}>
        <Text variant="body" style={{ flex: 1 }}>
          Usage this month
        </Text>
        <Text variant="mono" tone="secondary" tabular>
          {fmt.format(data?.requests ?? 0)} requests ·{' '}
          {fmt.format((data?.inputTokens ?? 0) + (data?.outputTokens ?? 0))} tokens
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
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 40,
    flexWrap: 'wrap',
  },
  stacked: { gap: space[3], paddingVertical: space[3] },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: {
    minHeight: 36,
    paddingHorizontal: space[3],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    maxWidth: '100%',
  },
});

import { useRouter } from 'expo-router';
import { FileText, FileUp, PenLine } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, CourseTab, Divider, EmptyState, Meta, PressableScale, Screen, Text } from '@/components/ui';
import { db } from '@/database/client';
import { documentsRepo, type DocumentSummary } from '@/database/repositories/documents';
import { useQuery } from '@/hooks/useQuery';
import { importPdfs, pdfSupported } from '@/services/documents';
import { mutate } from '@/stores/dataStore';
import { showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';
import { format } from '@/utils/date';

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function useImportPdfs(courseId: string | null) {
  const router = useRouter();
  const [importing, setImporting] = useState(false);
  const run = async () => {
    setImporting(true);
    try {
      const ids = await mutate(['documents'], () => importPdfs(courseId));
      if (ids.length === 1) router.push(`/document/${ids[0]}`);
      else if (ids.length > 1) showToast({ message: `Imported ${ids.length} documents` });
    } catch (e) {
      showError(e, 'Import failed');
    } finally {
      setImporting(false);
    }
  };
  return { importing, run };
}

export function DocumentList({ documents }: { documents: DocumentSummary[] }) {
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <Card padded={false}>
      {documents.map((d, i) => (
        <View key={d.id}>
          {i > 0 ? <Divider inset={space[5]} /> : null}
          <PressableScale
            static
            accessibilityRole="button"
            accessibilityLabel={`${d.title}, ${d.pageCount} pages`}
            onPress={() => router.push(`/document/${d.id}`)}
            style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.raised : 'transparent' }]}
          >
            {d.courseColor ? <CourseTab color={d.courseColor} height={36} /> : <View style={{ width: 3 }} />}
            <FileText size={iconSize.md} color={colors.textMuted} strokeWidth={iconStroke} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="body" numberOfLines={1}>
                {d.title}
              </Text>
              <Text variant="small" tone="secondary" numberOfLines={1}>
                {[d.courseName, `${d.pageCount} page${d.pageCount === 1 ? '' : 's'}`, formatBytes(d.sizeBytes)].filter(Boolean).join('  ·  ')}
              </Text>
            </View>
            {d.annotatedPages ? (
              <View style={styles.badge}>
                <PenLine size={14} color={colors.textMuted} strokeWidth={iconStroke} />
                <Meta>{d.annotatedPages}</Meta>
              </View>
            ) : null}
            <Meta>{format.dayMonth(d.lastOpenedAt ?? d.createdAt)}</Meta>
          </PressableScale>
        </View>
      ))}
    </Card>
  );
}

export function DocumentsScreen() {
  const { data, loading } = useQuery(() => documentsRepo.list(db()), ['documents', 'courses']);
  const { importing, run } = useImportPdfs(null);
  return (
    <Screen
      title="Documents"
      subtitle={data ? `${data.length} PDF${data.length === 1 ? '' : 's'}` : undefined}
      actions={
        pdfSupported ? <Button label="Import PDF" icon={FileUp} variant="primary" loading={importing} onPress={run} /> : undefined
      }
    >
      {!pdfSupported ? (
        <Card style={{ marginBottom: space[4] }}>
          <Text variant="small" tone="secondary">
            PDF import and rendering use the Android system PDF renderer, so they work in the Emerald app on your tablet but not in
            this browser preview.
          </Text>
        </Card>
      ) : null}
      {loading ? null : data?.length ? (
        <DocumentList documents={data} />
      ) : (
        <Card>
          <EmptyState
            icon={FileText}
            title="No documents yet"
            body="Import lecture slides and readings. Emerald keeps the original file untouched and stores your annotations separately."
            action={pdfSupported ? <Button label="Import a PDF" icon={FileUp} variant="primary" loading={importing} onPress={run} /> : undefined}
          />
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 64,
    paddingHorizontal: space[5],
    paddingVertical: space[2],
    borderRadius: radius.lg,
  },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});

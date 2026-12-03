import { BookOpenCheck, FlaskConical, Layers, Sigma, type LucideIcon } from 'lucide-react-native';
import { StyleSheet, Text as RNText, View } from 'react-native';

import { EMBED_KIND_LABELS, type EmbedKind, type PageEmbed } from '@/database/repositories/pageEmbeds';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily } from '@/theme/tokens';

const ICONS: Record<EmbedKind, LucideIcon> = {
  lesson: BookOpenCheck,
  lab_experiment: FlaskConical,
  lab_entry: FlaskConical,
  formula: Sigma,
  flashcard_deck: Layers,
};

// Paper stays light in both themes, so the card uses fixed paper tones (like link badges).
const CARD_BG = '#FFFFFF';
const INK = '#101412';
const INK_SOFT = '#55625C';
const DIM_BG = '#EEF1EF';

/** Embedded block cards, drawn in page coordinates over the ink. Taps arrive through the surface's hotspots. */
export function EmbedLayer({ items }: { items: readonly PageEmbed[] }) {
  const { colors } = useTheme();
  return (
    <>
      {items.map((e) => {
        const Icon = ICONS[e.kind];
        const dim = e.missing;
        return (
          <View
            key={e.id}
            pointerEvents="none"
            style={[styles.card, { left: e.x, top: e.y, width: e.width, height: e.height, borderColor: dim ? INK_SOFT : colors.primary, backgroundColor: dim ? DIM_BG : CARD_BG }]}
          >
            <View style={[styles.icon, { backgroundColor: dim ? DIM_BG : colors.primary }]}>
              <Icon size={24} color={dim ? INK_SOFT : colors.onPrimary} strokeWidth={2} />
            </View>
            <View style={styles.body}>
              <RNText style={styles.kind} numberOfLines={1}>
                {EMBED_KIND_LABELS[e.kind]}
              </RNText>
              <RNText style={styles.title} numberOfLines={1}>
                {dim ? 'No longer available' : e.title}
              </RNText>
              {e.detail && !dim ? (
                <RNText style={styles.detail} numberOfLines={1}>
                  {e.detail}
                </RNText>
              ) : null}
            </View>
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    borderWidth: 2,
    borderRadius: 14,
  },
  icon: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, gap: 2 },
  kind: { fontFamily: fontFamily.medium, fontSize: 14, lineHeight: 18, color: INK_SOFT },
  title: { fontFamily: fontFamily.medium, fontSize: 20, lineHeight: 26, color: INK },
  detail: { fontFamily: fontFamily.regular, fontSize: 14, lineHeight: 18, color: INK_SOFT },
});

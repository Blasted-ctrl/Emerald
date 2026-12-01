import { Image, StyleSheet, View } from 'react-native';

import { RichText } from '@/components/rich';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

/** One side of a card: optional image above Markdown/LaTeX text. */
export function CardFace({
  text,
  image,
  size = 'body',
  imageHeight = 220,
  label,
}: {
  text: string;
  image: string | null;
  size?: 'body' | 'small';
  imageHeight?: number;
  /** Accessibility label for the image. */
  label: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space[3] }}>
      {image ? (
        <Image
          source={{ uri: image }}
          resizeMode="contain"
          accessibilityLabel={label}
          style={[styles.image, { height: imageHeight, backgroundColor: colors.raised, borderColor: colors.hairline }]}
        />
      ) : null}
      {text.trim() ? <RichText text={text} size={size} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  image: { width: '100%', borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
});

import { Canvas, Group, Picture, type SkPicture } from '@shopify/react-native-skia';
import { View } from 'react-native';

import { useSetting } from '@/stores/settingsStore';
import { useTheme } from '@/theme/ThemeProvider';

import { paperPicture } from '../ink/skia';
import { A4_HEIGHT, PAGE_WIDTH, type PaperTemplate } from '../ink/types';

/** Small rendering of a page: its paper and, optionally, its ink. */
export function PagePreview({
  template,
  ink,
  width,
  selected,
}: {
  template: PaperTemplate;
  ink?: SkPicture | null;
  width: number;
  selected?: boolean;
}) {
  const { colors } = useTheme();
  const paperTone = useSetting('paperTone');
  const height = (width * A4_HEIGHT) / PAGE_WIDTH;
  const k = width / PAGE_WIDTH;
  return (
    <View
      style={{
        width: width + 4,
        height: height + 4,
        padding: 1,
        borderRadius: 4,
        borderWidth: 1,
        borderColor: selected ? colors.primary : colors.hairlineStrong,
      }}
    >
      <Canvas style={{ width, height }} pointerEvents="none">
        <Group transform={[{ scale: k }]}>
          <Picture picture={paperPicture(template, PAGE_WIDTH, A4_HEIGHT, paperTone)} />
          {ink ? <Picture picture={ink} /> : null}
        </Group>
      </Canvas>
    </View>
  );
}

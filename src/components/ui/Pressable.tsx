import { forwardRef, useState, type ComponentRef } from 'react';
import { Pressable as RNPressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { motion } from '@/theme/tokens';

const AnimatedPressable = Animated.createAnimatedComponent(RNPressable);

export type PressableScaleProps = Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle> | ((state: { pressed: boolean }) => StyleProp<ViewStyle>);
  /** Disable the press scale for large surfaces where motion would distract. */
  static?: boolean;
  scaleTo?: number;
};

/**
 * Pressable with subtle tactile feedback: scales to 0.97 on press-in and
 * eases back on release. Interruptible (each press restarts the timing).
 *
 * The pressed state is tracked here rather than through Pressable's style
 * callback, because animated components only accept static style values.
 */
export const PressableScale = forwardRef<ComponentRef<typeof RNPressable>, PressableScaleProps>(
  function PressableScale(
    { static: isStatic, scaleTo = motion.pressScale, onPressIn, onPressOut, style, ...rest },
    ref,
  ) {
    const reduceMotion = useReducedMotion();
    const [pressed, setPressed] = useState(false);
    const scale = useSharedValue(1);
    const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
    const animate = !isStatic && !reduceMotion;
    const resolved = typeof style === 'function' ? style({ pressed }) : style;

    return (
      <AnimatedPressable
        ref={ref}
        {...rest}
        onPressIn={(e) => {
          setPressed(true);
          if (animate)
            scale.value = withTiming(scaleTo, {
              duration: motion.duration.press,
              easing: motion.easing,
            });
          onPressIn?.(e);
        }}
        onPressOut={(e) => {
          setPressed(false);
          if (animate)
            scale.value = withTiming(1, { duration: motion.duration.fast, easing: motion.easing });
          onPressOut?.(e);
        }}
        style={animate ? [resolved, animated] : resolved}
      />
    );
  },
);

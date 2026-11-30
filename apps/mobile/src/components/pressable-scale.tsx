import { type ReactNode, useState } from "react";
import {
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  type AnimatedStyle,
  useReducedMotion,
} from "react-native-reanimated";
import { triggerLightImpact } from "@/hooks/use-haptics";
import { CSS_EASE_OUT, motion } from "@/theme";

export type PressableScaleProps = Omit<PressableProps, "style" | "children"> & {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  haptic?: boolean;
};

const baseAnimatedStyle: AnimatedStyle<ViewStyle> = {
  transform: [{ scale: 1 }],
  opacity: 1,
  transitionProperty: ["transform", "opacity"],
  transitionDuration: `${motion.press}ms`,
  transitionTimingFunction: CSS_EASE_OUT,
};

const pressedStyle: AnimatedStyle<ViewStyle> = {
  transform: [{ scale: 0.97 }],
  opacity: 0.88,
};

const pressedReducedStyle: AnimatedStyle<ViewStyle> = {
  opacity: 0.72,
};

/**
 * Tactile press feedback for buttons and cards:
 * 120ms CSS transition to scale(0.97) on press-in, no shared value needed.
 */
export function PressableScale({
  children,
  style,
  disabled,
  haptic = false,
  onPress,
  onPressIn,
  onPressOut,
  hitSlop = 8,
  pressRetentionOffset = 16,
  ...rest
}: PressableScaleProps) {
  const [pressed, setPressed] = useState(false);
  const reducedMotion = useReducedMotion();

  return (
    <Pressable
      disabled={disabled}
      hitSlop={hitSlop}
      pressRetentionOffset={pressRetentionOffset}
      onPress={(event) => {
        if (haptic) triggerLightImpact();
        onPress?.(event);
      }}
      onPressIn={(event) => {
        setPressed(true);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        setPressed(false);
        onPressOut?.(event);
      }}
      {...rest}
    >
      <Animated.View
        style={[
          baseAnimatedStyle,
          pressed && !disabled
            ? reducedMotion
              ? pressedReducedStyle
              : pressedStyle
            : undefined,
          style,
        ]}
      >
        {children}
      </Animated.View>
    </Pressable>
  );
}

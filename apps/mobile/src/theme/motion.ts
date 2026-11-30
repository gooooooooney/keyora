import { cubicBezier, Easing, ReduceMotion } from "react-native-reanimated";

/**
 * Shared motion tokens aligned with expo-animation:
 * - Press feedback <= 150ms via CSS transition
 * - UI transitions <= 300ms with strong ease-out
 * - Finger-driven gestures hand off velocity into perceptual springs
 */
export const motion = {
  press: 120,
  fast: 150,
  base: 250,
  slow: 300,
  stagger: 40,
} as const;

export const CSS_EASE_OUT = cubicBezier(0.23, 1, 0.32, 1);

export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
export const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);
export const EASE_SHEET = Easing.bezier(0.32, 0.72, 0, 1);

export const springs = {
  settle: {
    duration: 400,
    dampingRatio: 1,
    reduceMotion: ReduceMotion.System,
  },
  snapBack: {
    duration: 400,
    dampingRatio: 0.8,
    reduceMotion: ReduceMotion.System,
  },
  sheet: {
    duration: 300,
    dampingRatio: 0.8,
    reduceMotion: ReduceMotion.System,
  },
} as const;

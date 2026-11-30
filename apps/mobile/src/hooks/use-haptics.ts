import * as Haptics from "expo-haptics";
import { useCallback } from "react";

const isNative =
  process.env.EXPO_OS === "ios" || process.env.EXPO_OS === "android";

export function triggerSelectionHaptic() {
  if (!isNative) return;
  void Haptics.selectionAsync();
}

export function triggerLightImpact() {
  if (!isNative) return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
}

export function triggerMediumImpact() {
  if (!isNative) return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
}

export function triggerSuccessHaptic() {
  if (!isNative) return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
}

export function triggerErrorHaptic() {
  if (!isNative) return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
}

export function useHaptics() {
  const selection = useCallback(() => triggerSelectionHaptic(), []);
  const light = useCallback(() => triggerLightImpact(), []);
  const medium = useCallback(() => triggerMediumImpact(), []);
  const success = useCallback(() => triggerSuccessHaptic(), []);
  const error = useCallback(() => triggerErrorHaptic(), []);

  return { selection, light, medium, success, error };
}

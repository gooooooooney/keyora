import { useEffect } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeInDown, FadeOutDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  EASE_OUT,
  motion,
  radius,
  shadows,
  spacing,
  useBrandColors,
} from "@/theme";
import { SymbolIcon } from "./symbol-icon";
import { ThemedText } from "./themed-text";

const TOAST_ENTER = FadeInDown.duration(motion.base).easing(EASE_OUT);
const TOAST_EXIT = FadeOutDown.duration(200).easing(EASE_OUT);

export function FeedbackToast({
  message,
  kind = "notice",
  onDismiss,
}: {
  message: string | null;
  kind?: "notice" | "error";
  onDismiss: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { brand } = useBrandColors();

  useEffect(() => {
    if (!message || kind === "error") return;
    const timer = setTimeout(onDismiss, 3200);
    return () => clearTimeout(timer);
  }, [message, kind, onDismiss]);

  if (!message) return null;

  const isError = kind === "error";

  return (
    <Animated.View
      entering={TOAST_ENTER}
      exiting={TOAST_EXIT}
      pointerEvents="box-none"
      style={[
        styles.wrapper,
        {
          bottom: Math.max(insets.bottom, spacing.md) + spacing.sm,
        },
      ]}
    >
      <View
        accessibilityRole="alert"
        style={[
          styles.pill,
          {
            backgroundColor: isError ? brand.destructiveBg : brand.toastBg,
            boxShadow: shadows.overlay,
          },
        ]}
      >
        <SymbolIcon
          name={
            isError ? "exclamationmark.circle.fill" : "checkmark.circle.fill"
          }
          size={18}
          color={brand.toastText}
        />
        <ThemedText
          variant="footnote"
          selectable={isError}
          style={[styles.text, { color: brand.toastText }]}
          numberOfLines={3}
        >
          {message}
        </ThemedText>
        <Pressable
          onPress={onDismiss}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="关闭提示"
        >
          <SymbolIcon name="xmark" size={14} color={brand.toastText} />
        </Pressable>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: "absolute",
    left: spacing.md,
    right: spacing.md,
    zIndex: 50,
    alignItems: "center",
  },
  pill: {
    width: "100%",
    maxWidth: 480,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.smMd,
    borderRadius: radius.lg,
    borderCurve: "continuous",
  },
  text: {
    flex: 1,
    fontWeight: "500",
  },
});

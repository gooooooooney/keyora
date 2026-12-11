import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet } from "react-native";
import { colors, radius, spacing } from "@/theme";
import { PressableScale } from "./pressable-scale";
import { ThemedText } from "./themed-text";

export const RESEND_SECONDS = 60;

/** 60 秒重发冷却倒计时。 */
export function useResendCooldown() {
  const [secondsLeft, setSecondsLeft] = useState(0);
  useEffect(() => {
    if (secondsLeft <= 0) return undefined;
    const timer = setInterval(() => {
      setSecondsLeft((current) => Math.max(0, current - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [secondsLeft]);
  return {
    secondsLeft,
    start: () => setSecondsLeft(RESEND_SECONDS),
    reset: () => setSecondsLeft(0),
  };
}

/**
 * 「发送验证码」按钮：发送中显示加载指示，发送成功后由调用方
 * 启动 60 秒重发冷却倒计时。
 */
export function SendCodeButton({
  label,
  sending = false,
  secondsLeft = 0,
  disabled = false,
  onPress,
}: {
  label: string;
  sending?: boolean;
  secondsLeft?: number;
  disabled?: boolean;
  onPress: () => void;
}) {
  const enabled = !disabled && !sending && secondsLeft <= 0;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled, busy: sending }}
      disabled={!enabled}
      onPress={onPress}
      hitSlop={4}
      style={styles.button}
    >
      {sending ? (
        <ActivityIndicator size="small" color={colors.tint as string} />
      ) : (
        <ThemedText
          variant="caption"
          numberOfLines={1}
          style={{ color: enabled ? colors.tint : colors.tertiaryLabel }}
        >
          {secondsLeft > 0 ? `${secondsLeft}s 后重发` : label}
        </ThemedText>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.sm,
    minWidth: 44,
    minHeight: 32,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
});

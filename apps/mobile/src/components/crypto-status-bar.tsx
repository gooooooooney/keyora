import { StyleSheet, View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import {
  colors,
  radius,
  spacing,
  type ThemeMode,
  useBrandColors,
} from "@/theme";
import { ThemedText } from "./themed-text";

const DOT_PULSE = {
  "0%": { opacity: 0.45, transform: [{ scale: 0.92 }] },
  "50%": { opacity: 1, transform: [{ scale: 1.15 }] },
  "100%": { opacity: 0.45, transform: [{ scale: 0.92 }] },
};

/**
 * Compact monospace cryptographic telemetry pill.
 * Surfaces real Keyora E2EE primitives (AES-256-GCM · ARGON2ID · ZERO-KNOWLEDGE).
 */
export function CryptoStatusBar({
  label = "E2EE · AES-256-GCM · ARGON2ID",
  status = "active",
  themeMode,
}: {
  label?: string;
  status?: "active" | "warning";
  themeMode?: ThemeMode;
}) {
  const { brand } = useBrandColors(themeMode);
  const reducedMotion = useReducedMotion();
  const isWarning = status === "warning";

  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: isWarning ? brand.warningSoft : brand.techSoft,
          borderColor: isWarning ? colors.warning : brand.techBorder,
        },
      ]}
    >
      <Animated.View
        style={[
          styles.dot,
          {
            backgroundColor: isWarning ? colors.warning : brand.liveDot,
          },
          !reducedMotion && {
            animationName: DOT_PULSE,
            animationDuration: "2.4s",
            animationTimingFunction: "ease-in-out",
            animationIterationCount: "infinite",
          },
        ]}
      />
      <ThemedText
        variant="telemetry"
        numberOfLines={1}
        style={{
          color: isWarning ? colors.warning : brand.techCyan,
        }}
      >
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "center",
    gap: spacing.xs + 2,
    paddingHorizontal: spacing.smMd,
    paddingVertical: spacing.xs + 1,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});

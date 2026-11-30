import { StyleSheet, View } from "react-native";
import Animated, {
  FadeInDown,
  useReducedMotion,
} from "react-native-reanimated";
import { GlassSurface } from "@/components/glass-surface";
import { SymbolIcon } from "@/components/symbol-icon";
import { ThemedText } from "@/components/themed-text";
import {
  colors,
  EASE_OUT,
  motion,
  radius,
  spacing,
  useBrandColors,
} from "@/theme";

const CARD_ENTER = FadeInDown.duration(motion.base).easing(EASE_OUT);

export function VaultSummaryCard({
  totalCount,
  favoriteCount,
  folderCount,
  writeStatus,
  accountEmail,
}: {
  totalCount: number;
  favoriteCount: number;
  folderCount: number;
  writeStatus: "idle" | "unknown";
  accountEmail?: string;
}) {
  const { brand } = useBrandColors();
  const reducedMotion = useReducedMotion();
  const isWarning = writeStatus === "unknown";

  return (
    <Animated.View entering={reducedMotion ? undefined : CARD_ENTER}>
      <GlassSurface cornerRadius={radius.xl} style={styles.surface}>
        <View style={styles.topRow}>
          <View style={styles.identity}>
            <View
              style={[
                styles.shieldBadge,
                {
                  backgroundColor: isWarning
                    ? brand.warningSoft
                    : brand.successSoft,
                },
              ]}
            >
              <SymbolIcon
                name={
                  isWarning
                    ? "exclamationmark.triangle.fill"
                    : "checkmark.shield.fill"
                }
                size={18}
                color={isWarning ? colors.warning : colors.success}
              />
            </View>
            <View style={styles.identityText}>
              <ThemedText variant="headline" numberOfLines={1}>
                {isWarning ? "同步状态待核对" : "端到端已加密"}
              </ThemedText>
              <ThemedText variant="footnote" numberOfLines={1}>
                {accountEmail || "AES-256-GCM · 本地安全解密"}
              </ThemedText>
            </View>
          </View>
        </View>

        <View style={[styles.divider, { backgroundColor: colors.separator }]} />

        <View style={styles.metricsRow}>
          <MetricCell label="全部账号" value={totalCount} />
          <View
            style={[
              styles.metricDivider,
              { backgroundColor: colors.separator },
            ]}
          />
          <MetricCell label="收藏" value={favoriteCount} />
          <View
            style={[
              styles.metricDivider,
              { backgroundColor: colors.separator },
            ]}
          />
          <MetricCell label="文件夹" value={folderCount} />
        </View>
      </GlassSurface>
    </Animated.View>
  );
}

function MetricCell({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.metricCell}>
      <ThemedText variant="metric">{value}</ThemedText>
      <ThemedText variant="caption">{label}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  surface: {
    padding: spacing.md,
    gap: spacing.smMd,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  identity: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.smMd,
    flex: 1,
  },
  shieldBadge: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  identityText: {
    flex: 1,
    gap: 2,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  metricsRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  metricCell: {
    flex: 1,
    alignItems: "center",
    gap: 2,
  },
  metricDivider: {
    width: StyleSheet.hairlineWidth,
    height: 28,
  },
});

import { ActivityIndicator, StyleSheet, View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import { CryptoStatusBar } from "@/components/crypto-status-bar";
import { GlassSurface } from "@/components/glass-surface";
import { PressableScale } from "@/components/pressable-scale";
import { SymbolIcon } from "@/components/symbol-icon";
import { ThemedText } from "@/components/themed-text";
import { colors, radius, spacing, useBrandColors } from "@/theme";

const SPIN_KEYFRAMES = {
  "0%": { transform: [{ rotate: "0deg" }] },
  "100%": { transform: [{ rotate: "360deg" }] },
};

export function VaultSummaryCard({
  totalCount,
  favoriteCount,
  folderCount,
  writeStatus,
  accountEmail,
  offlineSavedAt,
  syncing = false,
  syncingMessage,
  onRetryConnection,
}: {
  totalCount: number;
  favoriteCount: number;
  folderCount: number;
  writeStatus: "idle" | "unknown";
  accountEmail?: string;
  offlineSavedAt?: number | null;
  syncing?: boolean;
  syncingMessage?: string | null;
  onRetryConnection?: () => void;
}) {
  const { brand } = useBrandColors();
  const reducedMotion = useReducedMotion();
  const isWarning = writeStatus === "unknown";

  const spinIcon =
    syncing && reducedMotion ? (
      <ActivityIndicator size="small" color={brand.techCyan} />
    ) : (
      <Animated.View
        style={
          syncing
            ? {
                animationName: SPIN_KEYFRAMES,
                animationDuration: "900ms",
                animationTimingFunction: "linear",
                animationIterationCount: "infinite",
              }
            : undefined
        }
      >
        <SymbolIcon name="arrow.clockwise" size={14} color={brand.techCyan} />
      </Animated.View>
    );

  return (
    <GlassSurface accentBorder cornerRadius={radius.xl} style={styles.surface}>
      <View style={styles.topRow}>
        <View style={styles.identity}>
          <View
            style={[
              styles.shieldBadge,
              {
                backgroundColor: isWarning ? brand.warningSoft : brand.techSoft,
                borderColor: isWarning ? colors.warning : brand.techBorder,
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
              color={isWarning ? colors.warning : brand.techCyan}
            />
          </View>
          <View style={styles.identityText}>
            <ThemedText variant="headline" numberOfLines={1}>
              {isWarning
                ? "同步状态待核对"
                : offlineSavedAt
                  ? "离线模式 · 只读"
                  : "端到端已加密"}
            </ThemedText>
            <ThemedText variant="footnote" numberOfLines={1}>
              {syncing
                ? (syncingMessage ?? "正在同步云端…")
                : offlineSavedAt
                  ? `上次同步 ${new Date(offlineSavedAt).toLocaleString()}`
                  : accountEmail || "AES-256-GCM · 本地安全解密"}
            </ThemedText>
          </View>
          {offlineSavedAt && onRetryConnection ? (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={syncing ? "正在同步" : "重试连接"}
              accessibilityState={{ busy: syncing, disabled: syncing }}
              disabled={syncing}
              haptic
              onPress={onRetryConnection}
              style={[
                styles.retryButton,
                {
                  backgroundColor: brand.techSoft,
                  borderColor: brand.techBorder,
                  opacity: syncing ? 0.85 : 1,
                },
              ]}
            >
              {spinIcon}
              <ThemedText
                variant="caption"
                style={[styles.retryLabel, { color: brand.techCyan }]}
              >
                {syncing ? "同步中…" : "刷新"}
              </ThemedText>
            </PressableScale>
          ) : syncing ? (
            <View
              accessibilityRole="progressbar"
              accessibilityLabel={syncingMessage ?? "正在同步"}
              style={[
                styles.retryButton,
                {
                  backgroundColor: brand.techSoft,
                  borderColor: brand.techBorder,
                },
              ]}
            >
              {spinIcon}
              <ThemedText
                variant="caption"
                style={[styles.retryLabel, { color: brand.techCyan }]}
              >
                同步中…
              </ThemedText>
            </View>
          ) : null}
        </View>
      </View>

      <View style={styles.telemetryRow}>
        <CryptoStatusBar
          label={
            syncing
              ? "SYNCING · CHECKING SERVER"
              : offlineSavedAt
                ? "OFFLINE SNAPSHOT · READ ONLY"
                : isWarning
                  ? "SYNC CHECK REQUIRED"
                  : "AES-256-GCM · LOCAL KDF"
          }
          status={isWarning ? "warning" : "active"}
        />
      </View>

      <View style={[styles.divider, { backgroundColor: colors.separator }]} />

      <View style={styles.metricsRow}>
        <MetricCell
          label="全部账号"
          value={totalCount}
          accent={brand.techCyan}
        />
        <View
          style={[styles.metricDivider, { backgroundColor: colors.separator }]}
        />
        <MetricCell label="收藏" value={favoriteCount} />
        <View
          style={[styles.metricDivider, { backgroundColor: colors.separator }]}
        />
        <MetricCell label="文件夹" value={folderCount} />
      </View>
    </GlassSurface>
  );
}

function MetricCell({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent?: string;
}) {
  return (
    <View style={styles.metricCell}>
      <ThemedText
        variant="metric"
        style={accent ? { color: accent } : undefined}
      >
        {value}
      </ThemedText>
      <ThemedText variant="caption">{label}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  surface: {
    padding: spacing.md,
    gap: spacing.smMd,
  },
  retryButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    paddingHorizontal: spacing.smMd,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  retryLabel: {
    fontWeight: "600",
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
    width: 38,
    height: 38,
    borderRadius: radius.md,
    borderCurve: "continuous",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  identityText: {
    flex: 1,
    gap: 2,
  },
  telemetryRow: {
    alignItems: "flex-start",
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

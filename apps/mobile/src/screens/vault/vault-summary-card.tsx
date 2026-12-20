import { StyleSheet, View } from "react-native";
import { CryptoStatusBar } from "@/components/crypto-status-bar";
import { GlassSurface } from "@/components/glass-surface";
import { PressableScale } from "@/components/pressable-scale";
import { SymbolIcon } from "@/components/symbol-icon";
import { ThemedText } from "@/components/themed-text";
import { colors, radius, spacing, useBrandColors } from "@/theme";

export function VaultSummaryCard({
  totalCount,
  favoriteCount,
  folderCount,
  writeStatus,
  accountEmail,
  offlineSavedAt,
  onRetryConnection,
}: {
  totalCount: number;
  favoriteCount: number;
  folderCount: number;
  writeStatus: "idle" | "unknown";
  accountEmail?: string;
  offlineSavedAt?: number | null;
  onRetryConnection?: () => void;
}) {
  const { brand } = useBrandColors();
  const isWarning = writeStatus === "unknown";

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
              {offlineSavedAt
                ? `上次同步 ${new Date(offlineSavedAt).toLocaleString()}`
                : accountEmail || "AES-256-GCM · 本地安全解密"}
            </ThemedText>
          </View>
          {offlineSavedAt && onRetryConnection ? (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="重试连接"
              onPress={onRetryConnection}
              style={styles.retryButton}
            >
              <SymbolIcon
                name="arrow.clockwise"
                size={16}
                color={brand.techCyan}
              />
            </PressableScale>
          ) : null}
        </View>
      </View>

      <View style={styles.telemetryRow}>
        <CryptoStatusBar
          label={
            offlineSavedAt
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
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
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

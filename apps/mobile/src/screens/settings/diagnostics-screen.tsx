import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, useColorScheme, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ActionButton } from "@/components/action-button";
import { GlassSurface } from "@/components/glass-surface";
import { PressableScale } from "@/components/pressable-scale";
import { StateView } from "@/components/state-view";
import { SymbolIcon } from "@/components/symbol-icon";
import { ThemedText } from "@/components/themed-text";
import {
  clearNetworkLogs,
  getNetworkLogs,
  type NetworkLogEntry,
  testServerHealth,
} from "@/debug/network-log";
import { triggerErrorHaptic, triggerSuccessHaptic } from "@/hooks/use-haptics";
import { useMobileSession } from "@/session/use-mobile-session";
import { normalizeServerUrl } from "@/storage/secure";
import { colors, radius, spacing, useBrandColors } from "@/theme";

export function DiagnosticsScreen() {
  useColorScheme();
  const insets = useSafeAreaInsets();
  const { brand } = useBrandColors();
  const { serverUrl } = useMobileSession();

  const [testing, setTesting] = useState(false);
  const [probeResult, setProbeResult] = useState<{
    ok: boolean;
    detail: string;
  } | null>(null);
  const [logs, setLogs] = useState<NetworkLogEntry[]>([]);

  useEffect(() => {
    setLogs(getNetworkLogs());
  }, []);

  async function runHealthCheck() {
    setTesting(true);
    setProbeResult(null);
    try {
      const normalized = normalizeServerUrl(serverUrl);
      const result = await testServerHealth(normalized);
      setProbeResult({ ok: result.ok, detail: result.detail });
      if (result.ok) {
        triggerSuccessHaptic();
      } else {
        triggerErrorHaptic();
      }
    } catch (err) {
      triggerErrorHaptic();
      setProbeResult({
        ok: false,
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLogs(getNetworkLogs());
      setTesting(false);
    }
  }

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor:
            process.env.EXPO_OS === "ios"
              ? "transparent"
              : colors.groupedBackground,
        },
      ]}
    >
      <View style={styles.header}>
        <ThemedText variant="title">网络诊断与日志</ThemedText>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="关闭诊断"
          onPress={() => router.back()}
          style={[styles.closeBtn, { backgroundColor: colors.systemFill }]}
        >
          <SymbolIcon
            name="xmark"
            size={15}
            color={colors.label}
            weight="semibold"
          />
        </PressableScale>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.md },
        ]}
      >
        <GlassSurface cornerRadius={radius.lg} style={styles.card}>
          <ThemedText variant="caption">当前目标服务器</ThemedText>
          <ThemedText variant="headline" selectable>
            {serverUrl || "未配置服务器地址"}
          </ThemedText>
          <ActionButton
            title="测试 /api/health 连接"
            icon="antenna.radiowaves.left.and.right"
            loading={testing}
            disabled={!serverUrl}
            onPress={() => void runHealthCheck()}
          />
        </GlassSurface>

        {probeResult ? (
          <View
            accessibilityRole="alert"
            style={[
              styles.probeBanner,
              {
                backgroundColor: probeResult.ok
                  ? brand.successSoft
                  : brand.destructiveSoft,
              },
            ]}
          >
            <SymbolIcon
              name={
                probeResult.ok
                  ? "checkmark.circle.fill"
                  : "exclamationmark.circle.fill"
              }
              size={16}
              color={probeResult.ok ? colors.success : colors.destructive}
            />
            <ThemedText
              variant="footnote"
              selectable
              style={{
                flex: 1,
                color: probeResult.ok ? colors.success : colors.destructive,
              }}
            >
              {probeResult.detail}
            </ThemedText>
          </View>
        ) : null}

        <View style={styles.logHeader}>
          <ThemedText variant="caption">
            最近请求记录（已脱敏，不含密码/令牌）
          </ThemedText>
          {logs.length > 0 ? (
            <ActionButton
              title="清空"
              variant="secondary"
              size="sm"
              onPress={() => {
                clearNetworkLogs();
                setLogs([]);
              }}
            />
          ) : null}
        </View>

        {logs.length === 0 ? (
          <StateView
            kind="empty"
            icon="network"
            title="暂无网络请求日志"
            message="点击上方「测试 /api/health 连接」或执行同步操作后，此处会显示状态码与耗时。"
          />
        ) : (
          <View style={styles.logList}>
            {logs.map((entry) => (
              <View
                key={entry.id}
                style={[
                  styles.logRow,
                  {
                    backgroundColor: colors.secondaryGroupedBackground,
                    borderColor: brand.hairline,
                  },
                ]}
              >
                <View style={styles.logTop}>
                  <ThemedText
                    variant="caption"
                    style={{
                      color: entry.ok ? colors.success : colors.destructive,
                      fontWeight: "700",
                    }}
                  >
                    {entry.method}{" "}
                    {entry.status !== null ? `HTTP ${entry.status}` : "ERR"}
                  </ThemedText>
                  <ThemedText variant="caption" style={styles.tabular}>
                    {entry.timestamp} · {entry.durationMs}ms
                  </ThemedText>
                </View>
                <ThemedText variant="footnote" selectable>
                  {entry.url}
                </ThemedText>
                {entry.error ? (
                  <ThemedText
                    variant="footnote"
                    selectable
                    style={{ color: colors.destructive }}
                  >
                    {entry.error}
                  </ThemedText>
                ) : null}
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingTop: spacing.lg,
    paddingBottom: spacing.smMd,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: spacing.md,
    gap: spacing.md,
  },
  card: {
    padding: spacing.md,
    gap: spacing.smMd,
  },
  probeBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.smMd,
    borderRadius: radius.md,
    borderCurve: "continuous",
  },
  logHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  logList: {
    gap: spacing.sm,
  },
  logRow: {
    borderWidth: 1,
    borderRadius: radius.md,
    borderCurve: "continuous",
    padding: spacing.smMd,
    gap: spacing.xs,
  },
  logTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  tabular: {
    fontVariant: ["tabular-nums"],
  },
});

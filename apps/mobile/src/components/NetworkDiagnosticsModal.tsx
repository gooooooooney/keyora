import { useEffect, useState } from "react";
import { Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  clearNetworkLogs,
  getNetworkLogs,
  type NetworkLogEntry,
  testServerHealth,
} from "../debug/network-log";
import { normalizeServerUrl } from "../storage/secure";
import type { ColorPalette } from "../theme/tokens";
import { Banner, Button, ModalHeader } from "./ui";

export function NetworkDiagnosticsModal({
  visible,
  serverUrl,
  palette,
  onClose,
}: {
  visible: boolean;
  serverUrl: string;
  palette: ColorPalette;
  onClose: () => void;
}) {
  const [testing, setTesting] = useState(false);
  const [probeResult, setProbeResult] = useState<{
    ok: boolean;
    detail: string;
  } | null>(null);
  const [logs, setLogs] = useState<NetworkLogEntry[]>([]);

  useEffect(() => {
    if (!visible) return;
    setLogs(getNetworkLogs());
    setProbeResult(null);
  }, [visible]);

  async function runHealthCheck() {
    setTesting(true);
    setProbeResult(null);
    try {
      const normalized = normalizeServerUrl(serverUrl);
      const result = await testServerHealth(normalized);
      setProbeResult({ ok: result.ok, detail: result.detail });
    } catch (error) {
      setProbeResult({
        ok: false,
        detail: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setLogs(getNetworkLogs());
      setTesting(false);
    }
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView
        style={[styles.container, { backgroundColor: palette.background }]}
      >
        <ModalHeader
          title="网络诊断与日志"
          onClose={onClose}
          palette={palette}
        />
        <ScrollView contentContainerStyle={styles.content}>
          <View
            style={[
              styles.card,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
              },
            ]}
          >
            <Text style={[styles.label, { color: palette.textMuted }]}>
              当前目标地址
            </Text>
            <Text selectable style={[styles.value, { color: palette.text }]}>
              {serverUrl || "未填写"}
            </Text>
            <View style={styles.actions}>
              <Button
                label="测试 /api/health 连接"
                onPress={() => void runHealthCheck()}
                loading={testing}
                palette={palette}
              />
            </View>
          </View>

          {probeResult ? (
            <Banner
              message={probeResult.detail}
              kind={probeResult.ok ? "notice" : "error"}
              palette={palette}
            />
          ) : null}

          <View style={styles.logHeader}>
            <Text style={[styles.sectionTitle, { color: palette.text }]}>
              最近请求记录（脱敏，不含密码/令牌）
            </Text>
            <Button
              label="清空"
              variant="secondary"
              compact
              palette={palette}
              onPress={() => {
                clearNetworkLogs();
                setLogs([]);
              }}
            />
          </View>

          {logs.length === 0 ? (
            <Text style={[styles.empty, { color: palette.textMuted }]}>
              暂无请求日志，点击上方「测试连接」或尝试登录即可查看详细状态码与报错原因。
            </Text>
          ) : (
            <View style={styles.logList}>
              {logs.map((entry) => (
                <View
                  key={entry.id}
                  style={[
                    styles.logRow,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                    },
                  ]}
                >
                  <View style={styles.logTop}>
                    <Text
                      style={[
                        styles.logMethod,
                        { color: entry.ok ? palette.success : palette.danger },
                      ]}
                    >
                      {entry.method}{" "}
                      {entry.status !== null ? `HTTP ${entry.status}` : "ERR"}
                    </Text>
                    <Text
                      style={[styles.logMeta, { color: palette.textMuted }]}
                    >
                      {entry.timestamp} · {entry.durationMs}ms
                    </Text>
                  </View>
                  <Text
                    selectable
                    style={[styles.logUrl, { color: palette.text }]}
                  >
                    {entry.url}
                  </Text>
                  {entry.error ? (
                    <Text
                      selectable
                      style={[styles.logError, { color: palette.danger }]}
                    >
                      {entry.error}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    padding: 16,
    gap: 16,
    paddingBottom: 40,
  },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    gap: 8,
  },
  label: { fontSize: 12 },
  value: { fontSize: 14, fontWeight: "600" },
  actions: { marginTop: 6 },
  logHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: "600",
    flex: 1,
  },
  empty: {
    fontSize: 13,
    lineHeight: 19,
  },
  logList: {
    gap: 8,
  },
  logRow: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  logTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  logMethod: {
    fontSize: 12,
    fontWeight: "700",
  },
  logMeta: {
    fontSize: 11,
  },
  logUrl: {
    fontSize: 12,
  },
  logError: {
    fontSize: 12,
    lineHeight: 17,
  },
});

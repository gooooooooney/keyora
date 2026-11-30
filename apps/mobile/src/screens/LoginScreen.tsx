import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import appConfig from "../../app.json";
import { NetworkDiagnosticsModal } from "../components/NetworkDiagnosticsModal";
import { Banner, Button, TextField } from "../components/ui";
import { testServerHealth } from "../debug/network-log";
import { useMobileSession } from "../session/use-mobile-session";
import { normalizeServerUrl } from "../storage/secure";
import type { ColorPalette } from "../theme/tokens";

export function LoginScreen({ palette }: { palette: ColorPalette }) {
  const {
    serverUrl: savedUrl,
    busy,
    busyMessage,
    error,
    notice,
    signIn,
    clearFeedback,
  } = useMobileSession();
  const defaultOrigin =
    typeof appConfig.expo?.extra?.apiOrigin === "string"
      ? appConfig.expo.extra.apiOrigin
      : "";
  const [serverUrl, setServerUrl] = useState(savedUrl || defaultOrigin);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [testing, setTesting] = useState(false);
  const [diagVisible, setDiagVisible] = useState(false);
  const [healthBanner, setHealthBanner] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (savedUrl) setServerUrl(savedUrl);
  }, [savedUrl]);

  async function handleSubmit() {
    setHealthBanner(null);
    await signIn(serverUrl, email, password);
  }

  async function handleQuickHealthTest() {
    setTesting(true);
    setHealthBanner(null);
    try {
      const normalized = normalizeServerUrl(serverUrl);
      const result = await testServerHealth(normalized);
      setHealthBanner({ ok: result.ok, message: result.detail });
    } catch (err) {
      setHealthBanner({
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  }

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: palette.background }]}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <Text style={[styles.brand, { color: palette.text }]}>Keyora</Text>
            <Text style={[styles.subtitle, { color: palette.textMuted }]}>
              登录账户后需再输入主密码解锁本地解密环境。
            </Text>
          </View>

          {error ? (
            <Banner
              message={error}
              kind="error"
              palette={palette}
              onDismiss={clearFeedback}
            />
          ) : null}
          {healthBanner ? (
            <Banner
              message={healthBanner.message}
              kind={healthBanner.ok ? "notice" : "error"}
              palette={palette}
              onDismiss={() => setHealthBanner(null)}
            />
          ) : null}
          {notice ? (
            <Banner
              message={notice}
              kind="notice"
              palette={palette}
              onDismiss={clearFeedback}
            />
          ) : null}

          <View style={styles.form}>
            <TextField
              label="服务器地址"
              value={serverUrl}
              onChangeText={setServerUrl}
              placeholder="https://keyora.gooney.app"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              helper="填写你已部署的 Keyora 网页版域名，与网页端共用同一份加密密码库。"
              palette={palette}
            />
            <TextField
              label="邮箱"
              value={email}
              onChangeText={setEmail}
              placeholder="name@example.com"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="username"
              palette={palette}
            />
            <TextField
              label="登录密码"
              value={password}
              onChangeText={setPassword}
              placeholder="输入账户登录密码"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="password"
              palette={palette}
            />
            <Button
              label={busy && busyMessage ? busyMessage : "登录"}
              onPress={() => void handleSubmit()}
              loading={busy}
              disabled={!serverUrl.trim() || !email.trim() || !password}
              palette={palette}
            />
            <View style={styles.diagRow}>
              <View style={styles.flex}>
                <Button
                  label="测试服务器连接"
                  variant="secondary"
                  compact
                  loading={testing}
                  disabled={!serverUrl.trim()}
                  palette={palette}
                  onPress={() => void handleQuickHealthTest()}
                />
              </View>
              <View style={styles.flex}>
                <Button
                  label="网络日志诊断"
                  variant="secondary"
                  compact
                  palette={palette}
                  onPress={() => setDiagVisible(true)}
                />
              </View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <NetworkDiagnosticsModal
        visible={diagVisible}
        serverUrl={serverUrl}
        palette={palette}
        onClose={() => setDiagVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 20,
    gap: 20,
  },
  header: {
    gap: 6,
  },
  brand: {
    fontSize: 28,
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
  },
  form: {
    gap: 14,
  },
  diagRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 4,
  },
});

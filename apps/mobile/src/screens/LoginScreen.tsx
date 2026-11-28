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
import { Banner, Button, TextField } from "../components/ui";
import { useMobileSession } from "../session/use-mobile-session";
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

  useEffect(() => {
    if (savedUrl) setServerUrl(savedUrl);
  }, [savedUrl]);

  async function handleSubmit() {
    await signIn(serverUrl, email, password);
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
              placeholder="https://keyora.example.com"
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
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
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
});

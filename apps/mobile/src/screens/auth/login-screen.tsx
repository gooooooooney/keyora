import { router } from "expo-router";
import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  useColorScheme,
  View,
} from "react-native";
import { ActionButton } from "@/components/action-button";
import { FormField } from "@/components/form-field";
import { GlassSurface } from "@/components/glass-surface";
import { SymbolIcon } from "@/components/symbol-icon";
import { ThemedText } from "@/components/themed-text";
import { testServerHealth } from "@/debug/network-log";
import { triggerErrorHaptic, triggerSuccessHaptic } from "@/hooks/use-haptics";
import { useMobileSession } from "@/session/use-mobile-session";
import { normalizeServerUrl } from "@/storage/secure";
import { colors, radius, spacing, useBrandColors } from "@/theme";
import appConfig from "../../../app.json";

export function LoginScreen() {
  useColorScheme();
  const { brand } = useBrandColors();
  const { serverUrl: savedUrl, busy, busyMessage, signIn } = useMobileSession();

  const defaultOrigin =
    typeof appConfig.expo?.extra?.apiOrigin === "string"
      ? appConfig.expo.extra.apiOrigin
      : "";

  const [serverUrl, setServerUrl] = useState(savedUrl || defaultOrigin);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [testing, setTesting] = useState(false);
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
      if (result.ok) {
        triggerSuccessHaptic();
      } else {
        triggerErrorHaptic();
      }
    } catch (err) {
      triggerErrorHaptic();
      setHealthBanner({
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={process.env.EXPO_OS === "ios" ? "padding" : undefined}
      style={[styles.flex, { backgroundColor: colors.groupedBackground }]}
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <GlassSurface cornerRadius={radius.xl} style={styles.introCard}>
          <View style={[styles.logoBadge, { backgroundColor: brand.accent }]}>
            <SymbolIcon
              name="key.fill"
              size={22}
              color={brand.accentContrast}
            />
          </View>
          <View style={styles.introText}>
            <ThemedText variant="headline">零知识端到端加密密码库</ThemedText>
            <ThemedText variant="footnote">
              登录账户后需在本地输入主密码派生解密密钥，服务端始终仅保存密文。
            </ThemedText>
          </View>
        </GlassSurface>

        {healthBanner ? (
          <View
            accessibilityRole="alert"
            style={[
              styles.healthBanner,
              {
                backgroundColor: healthBanner.ok
                  ? brand.successSoft
                  : brand.destructiveSoft,
              },
            ]}
          >
            <SymbolIcon
              name={
                healthBanner.ok
                  ? "checkmark.circle.fill"
                  : "exclamationmark.circle.fill"
              }
              size={16}
              color={healthBanner.ok ? colors.success : colors.destructive}
            />
            <ThemedText
              variant="footnote"
              selectable
              style={{
                flex: 1,
                color: healthBanner.ok ? colors.success : colors.destructive,
              }}
            >
              {healthBanner.message}
            </ThemedText>
          </View>
        ) : null}

        <GlassSurface cornerRadius={radius.lg} style={styles.formCard}>
          <FormField
            label="服务器地址"
            value={serverUrl}
            onChangeText={setServerUrl}
            placeholder="https://keyora.gooney.app"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            helper="填写已部署的 Keyora 网页版域名，与网页端共享同一份加密密码库。"
          />
          <FormField
            label="邮箱"
            value={email}
            onChangeText={setEmail}
            placeholder="name@example.com"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="username"
          />
          <FormField
            label="登录密码"
            value={password}
            onChangeText={setPassword}
            placeholder="输入账户登录密码"
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="password"
            onSubmitEditing={() => void handleSubmit()}
          />
          <ActionButton
            title={busy && busyMessage ? busyMessage : "登录账户"}
            icon="lock.open.fill"
            loading={busy}
            disabled={!serverUrl.trim() || !email.trim() || !password}
            onPress={() => void handleSubmit()}
          />
        </GlassSurface>

        <View style={styles.diagRow}>
          <ActionButton
            title="测试连接"
            variant="secondary"
            size="sm"
            icon="antenna.radiowaves.left.and.right"
            loading={testing}
            disabled={!serverUrl.trim()}
            onPress={() => void handleQuickHealthTest()}
            style={styles.flex}
          />
          <ActionButton
            title="网络诊断"
            variant="secondary"
            size="sm"
            icon="network"
            onPress={() => router.push("/diagnostics")}
            style={styles.flex}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  content: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.smMd,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  introCard: {
    padding: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.smMd,
  },
  logoBadge: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  introText: {
    flex: 1,
    gap: 2,
  },
  healthBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.smMd,
    borderRadius: radius.md,
    borderCurve: "continuous",
  },
  formCard: {
    padding: spacing.md,
    gap: spacing.md,
  },
  diagRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
});

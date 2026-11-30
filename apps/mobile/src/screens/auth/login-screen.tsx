import { router } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  TextInput,
  useColorScheme,
  View,
} from "react-native";
import Animated, {
  FadeInDown,
  useReducedMotion,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ActionButton } from "@/components/action-button";
import { PressableScale } from "@/components/pressable-scale";
import { SymbolIcon } from "@/components/symbol-icon";
import { ThemedText } from "@/components/themed-text";
import { testServerHealth } from "@/debug/network-log";
import { triggerErrorHaptic, triggerSuccessHaptic } from "@/hooks/use-haptics";
import { useKeyboardOpen } from "@/hooks/use-keyboard-open";
import { useMobileSession } from "@/session/use-mobile-session";
import { normalizeServerUrl } from "@/storage/secure";
import {
  colors,
  EASE_OUT,
  motion,
  radius,
  shadows,
  spacing,
  type,
  useBrandColors,
} from "@/theme";
import appConfig from "../../../app.json";

const HERO_ENTER = FadeInDown.duration(motion.base).easing(EASE_OUT);

export function LoginScreen() {
  useColorScheme();
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardOpen();
  const reducedMotion = useReducedMotion();
  const { brand } = useBrandColors();
  const { serverUrl: savedUrl, busy, busyMessage, signIn } = useMobileSession();

  const defaultOrigin =
    typeof appConfig.expo?.extra?.apiOrigin === "string"
      ? appConfig.expo.extra.apiOrigin
      : "";

  const [serverUrl, setServerUrl] = useState(savedUrl || defaultOrigin);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [editingServer, setEditingServer] = useState(
    !savedUrl && !defaultOrigin,
  );
  const [testing, setTesting] = useState(false);
  const [healthBanner, setHealthBanner] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const emailRef = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (savedUrl) setServerUrl(savedUrl);
  }, [savedUrl]);

  const canSubmit = Boolean(serverUrl.trim() && email.trim() && password);
  const isIOS = process.env.EXPO_OS === "ios";

  async function handleSubmit() {
    if (!canSubmit || busy) return;
    Keyboard.dismiss();
    setHealthBanner(null);
    await signIn(serverUrl, email, password);
  }

  async function handleQuickHealthTest() {
    if (!serverUrl.trim() || testing) return;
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

  const displayHost = serverUrl
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.groupedBackground,
          paddingTop: insets.top,
        },
      ]}
    >
      <View style={styles.topBar}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="测试服务器连接"
          onPress={() => void handleQuickHealthTest()}
          disabled={!serverUrl.trim() || testing}
          style={[
            styles.topPill,
            {
              backgroundColor: colors.secondaryGroupedBackground,
              borderColor: brand.hairline,
            },
          ]}
        >
          {testing ? (
            <ActivityIndicator size="small" color={colors.label as string} />
          ) : (
            <SymbolIcon
              name="antenna.radiowaves.left.and.right"
              size={14}
              color={colors.secondaryLabel}
            />
          )}
          <ThemedText variant="caption" numberOfLines={1}>
            {displayHost || "配置服务器"}
          </ThemedText>
        </PressableScale>

        <View style={styles.topActions}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={
              editingServer ? "收起服务器设置" : "修改服务器地址"
            }
            onPress={() => setEditingServer((prev) => !prev)}
            style={[
              styles.topIconBtn,
              {
                backgroundColor: colors.secondaryGroupedBackground,
                borderColor: brand.hairline,
              },
            ]}
          >
            <SymbolIcon
              name="server.rack"
              size={16}
              color={editingServer ? colors.tint : colors.label}
            />
          </PressableScale>

          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="网络诊断"
            onPress={() => router.push("/diagnostics")}
            style={[
              styles.topIconBtn,
              {
                backgroundColor: colors.secondaryGroupedBackground,
                borderColor: brand.hairline,
              },
            ]}
          >
            <SymbolIcon name="network" size={16} color={colors.label} />
          </PressableScale>
        </View>
      </View>

      <KeyboardAvoidingView
        behavior={process.env.EXPO_OS === "ios" ? "padding" : "height"}
        style={styles.flex}
      >
        <ScrollView
          style={styles.flex}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={styles.scrollContent}
        >
          <Animated.View
            entering={reducedMotion ? undefined : HERO_ENTER}
            style={styles.hero}
          >
            <View
              style={[
                styles.emblem,
                {
                  backgroundColor: brand.accent,
                  boxShadow: shadows.raised,
                },
              ]}
            >
              <SymbolIcon
                name="key.fill"
                size={28}
                color={brand.accentContrast}
                weight="semibold"
              />
            </View>
            <ThemedText variant="largeTitle" style={styles.heroTitle}>
              Keyora
            </ThemedText>
            <ThemedText variant="subhead" style={styles.heroSubtitle}>
              端到端加密的个人密码库
            </ThemedText>
          </Animated.View>

          {healthBanner ? (
            <View
              accessibilityRole="alert"
              style={[
                styles.banner,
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

          <View
            style={[
              styles.groupedForm,
              {
                backgroundColor: colors.secondaryGroupedBackground,
                borderColor: brand.hairline,
                boxShadow: shadows.card,
              },
            ]}
          >
            {editingServer ? (
              <>
                <View style={styles.inputRow}>
                  <ThemedText variant="subhead" style={styles.rowLabel}>
                    服务器
                  </ThemedText>
                  <TextInput
                    value={serverUrl}
                    onChangeText={setServerUrl}
                    placeholder="https://keyora.gooney.app"
                    placeholderTextColor={colors.tertiaryLabel as string}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    returnKeyType="next"
                    submitBehavior="submit"
                    onSubmitEditing={() => emailRef.current?.focus()}
                    style={[
                      styles.rowInput,
                      type.callout,
                      { color: colors.label },
                    ]}
                  />
                </View>
                <View
                  style={[
                    styles.hairline,
                    { backgroundColor: colors.separator },
                  ]}
                />
              </>
            ) : null}

            <View style={styles.inputRow}>
              <ThemedText variant="subhead" style={styles.rowLabel}>
                邮箱
              </ThemedText>
              <TextInput
                ref={emailRef}
                value={email}
                onChangeText={setEmail}
                placeholder="name@example.com"
                placeholderTextColor={colors.tertiaryLabel as string}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType={isIOS ? "default" : "email-address"}
                textContentType={isIOS ? "username" : undefined}
                autoComplete={isIOS ? undefined : "username"}
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => passwordRef.current?.focus()}
                style={[styles.rowInput, type.callout, { color: colors.label }]}
              />
            </View>

            <View
              style={[styles.hairline, { backgroundColor: colors.separator }]}
            />

            <View style={styles.inputRow}>
              <ThemedText variant="subhead" style={styles.rowLabel}>
                密码
              </ThemedText>
              <TextInput
                ref={passwordRef}
                value={password}
                onChangeText={setPassword}
                placeholder="输入账户登录密码"
                placeholderTextColor={colors.tertiaryLabel as string}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                textContentType={isIOS ? "password" : undefined}
                autoComplete={isIOS ? undefined : "current-password"}
                returnKeyType="go"
                onSubmitEditing={() => void handleSubmit()}
                style={[styles.rowInput, type.callout, { color: colors.label }]}
              />
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={showPassword ? "隐藏密码" : "显示密码"}
                onPress={() => setShowPassword((prev) => !prev)}
                style={styles.inlineIconBtn}
              >
                <SymbolIcon
                  name={showPassword ? "eye.slash" : "eye"}
                  size={17}
                  color={colors.secondaryLabel}
                />
              </PressableScale>
            </View>
          </View>

          <ThemedText variant="footnote" style={styles.footnote}>
            登录后需再输入主密码在本地派生密钥，服务端始终仅保存密文。
          </ThemedText>
        </ScrollView>

        <View
          style={[
            styles.bottomDock,
            {
              backgroundColor: colors.groupedBackground,
              borderTopColor: brand.hairline,
              paddingBottom: keyboardOpen
                ? spacing.smMd
                : Math.max(insets.bottom, spacing.md),
            },
          ]}
        >
          <ActionButton
            title={busy && busyMessage ? busyMessage : "继续登录"}
            icon="lock.open.fill"
            loading={busy}
            disabled={!canSubmit}
            onPress={() => void handleSubmit()}
          />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  topPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    paddingHorizontal: spacing.smMd,
    height: 34,
    borderRadius: radius.full,
    borderWidth: 1,
    maxWidth: "65%",
  },
  topActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  topIconBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.lg,
    gap: spacing.md,
  },
  hero: {
    alignItems: "center",
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  emblem: {
    width: 64,
    height: 64,
    borderRadius: radius.xl,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm,
  },
  heroTitle: {
    textAlign: "center",
  },
  heroSubtitle: {
    textAlign: "center",
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.smMd,
    paddingVertical: spacing.smMd,
    borderRadius: radius.md,
    borderCurve: "continuous",
  },
  groupedForm: {
    borderRadius: radius.lg,
    borderCurve: "continuous",
    borderWidth: 1,
    overflow: "hidden",
  },
  inputRow: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    gap: spacing.smMd,
  },
  rowLabel: {
    width: 52,
    color: colors.label,
    fontWeight: "500",
  },
  rowInput: {
    flex: 1,
    paddingVertical: spacing.smMd,
  },
  inlineIconBtn: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
    marginLeft: spacing.md,
  },
  footnote: {
    textAlign: "center",
    paddingHorizontal: spacing.sm,
  },
  bottomDock: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.smMd,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
